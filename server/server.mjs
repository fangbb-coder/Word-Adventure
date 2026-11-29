#!/usr/bin/env node
/**
 * Word Adventure 学习数据同步服务
 *
 * 零依赖 Node HTTP 服务，部署在 Caddy 之后（127.0.0.1:3001）。
 * 仅面向单个家庭账号场景：服务器保存一份全量数据，前端以 updatedAt 判断新旧。
 *
 * 接口：
 *   GET  /api/health  → { ok: true }
 *   GET  /api/data    → 有数据时 { data, revision }；无数据时 204
 *   PUT  /api/data    → 请求体 { data }，落盘后返回 { ok: true, revision }
 */
import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const HOST = process.env.HOST ?? '127.0.0.1'
const PORT = Number(process.env.PORT ?? 3001)
const DATA_DIR = process.env.DATA_DIR ?? '/var/lib/word-adventure'
const DATA_FILE = join(DATA_DIR, 'data.json')
const MAX_BODY_BYTES = 2 * 1024 * 1024
/** 共享密钥：前端与服务器一致才可读写；未配置时一律拒绝（fail closed） */
const API_TOKEN = process.env.API_TOKEN ?? ''
/** 认证失败限速：每个 IP 在时间窗口内最多失败次数，超出即 429，防止暴力猜密钥 */
const AUTH_FAILURE_LIMIT = 10
const AUTH_WINDOW_MS = 60_000

const authFailures = new Map()

/** 时间恒定比较，避免通过响应时差逐位猜测密钥 */
function tokenMatches(provided) {
  if (!API_TOKEN) return false
  const a = Buffer.from(String(provided))
  const b = Buffer.from(API_TOKEN)
  return a.length === b.length && timingSafeEqual(a, b)
}

function isAuthorized(request) {
  const apiKey = request.headers['x-api-key']
  const authorization = request.headers['authorization']
  const bearer =
    typeof authorization === 'string' && authorization.startsWith('Bearer ')
      ? authorization.slice(7)
      : ''
  return tokenMatches(apiKey) || tokenMatches(bearer)
}

function clientIp(request) {
  const forwarded = request.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.length > 0) return forwarded.split(',')[0].trim()
  return request.socket.remoteAddress ?? 'unknown'
}

function registerAuthFailure(ip) {
  const now = Date.now()
  const record = authFailures.get(ip)
  if (!record || now > record.resetAt) {
    authFailures.set(ip, { count: 1, resetAt: now + AUTH_WINDOW_MS })
    return
  }
  record.count += 1
}

function isRateLimited(ip) {
  const record = authFailures.get(ip)
  return Boolean(record && record.count > AUTH_FAILURE_LIMIT && Date.now() <= record.resetAt)
}

/** 认证失败统一走 401/429，不区分"密钥错误"与"缺少密钥"，避免探测 */
function rejectUnauthorized(response, ip) {
  registerAuthFailure(ip)
  json(response, 401, { error: 'unauthorized' })
}

/** 写入串行化，避免并发 PUT 交错覆盖 */
let writeChain = Promise.resolve()

function json(response, status, payload) {
  const body = JSON.stringify(payload)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  response.end(body)
}

function readState() {
  return readFile(DATA_FILE, 'utf8')
    .then((raw) => {
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object' || !parsed.data) return null
      return { data: parsed.data, revision: Number(parsed.revision) || 0 }
    })
    .catch((error) => {
      if (error?.code === 'ENOENT') return null
      throw error
    })
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('body too large'), { status: 413 }))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

async function saveState(state) {
  await mkdir(DATA_DIR, { recursive: true })
  const tmp = `${DATA_FILE}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(state), 'utf8')
  await rename(tmp, DATA_FILE)
}

/**
 * 写入前的基本结构校验：只接受本应用的数据形状，
 * 防止外部把任意 JSON 灌进存储（垃圾数据会随同步回灌到孩子的设备）。
 * 允许存在额外字段以保持向前兼容。
 */
function validateData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false
  if (!Number.isFinite(data.schemaVersion)) return false
  if (typeof data.nickname !== 'string' || data.nickname.length === 0 || data.nickname.length > 40) return false
  // updatedAt 是同步时序判断依据，必须是能被解析的时间戳
  if (typeof data.updatedAt !== 'string' || Number.isNaN(Date.parse(data.updatedAt))) return false
  if (!Number.isFinite(data.level) || data.level < 0) return false
  if (!Number.isFinite(data.xp) || data.xp < 0) return false
  if (!Number.isFinite(data.coins) || data.coins < 0) return false
  if (!Number.isFinite(data.streak) || data.streak < 0) return false
  if (typeof data.settings !== 'object' || data.settings === null || Array.isArray(data.settings)) return false
  const settings = data.settings
  if (typeof settings.pin !== 'string' || settings.pin.length > 8) return false
  if (!Number.isFinite(settings.startUnit) || settings.startUnit < 1 || settings.startUnit > 6) return false
  for (const key of ['sound', 'reduceMotion', 'autoSpeak']) {
    if (key in settings && typeof settings[key] !== 'boolean') return false
  }
  if (!Array.isArray(data.wrongBook) || data.wrongBook.length > 500) return false
  if (data.wrongBook.some((id) => typeof id !== 'string' || id.length > 64)) return false
  if (!Array.isArray(data.customBooks) || data.customBooks.length > 50) return false
  if (
    data.customBooks.some(
      (book) =>
        !book ||
        typeof book !== 'object' ||
        typeof book.id !== 'string' ||
        typeof book.name !== 'string' ||
        book.name.length > 30 ||
        !Array.isArray(book.words) ||
        book.words.length > 500,
    )
  )
    return false
  if (!Array.isArray(data.claimedSessions) || data.claimedSessions.length > 2000) return false
  if (data.claimedSessions.some((id) => typeof id !== 'string' || id.length > 64)) return false
  if (
    typeof data.wordProgress !== 'object' ||
    data.wordProgress === null ||
    Array.isArray(data.wordProgress) ||
    Object.keys(data.wordProgress).length > 2000
  )
    return false
  if (
    typeof data.levelClears !== 'object' ||
    data.levelClears === null ||
    Array.isArray(data.levelClears) ||
    Object.keys(data.levelClears).length > 64
  )
    return false
  return true
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
  const path = url.pathname

  if (path === '/api/health') {
    if (request.method !== 'GET') {
      json(response, 405, { error: 'method not allowed' })
      return
    }
    json(response, 200, { ok: true })
    return
  }

  if (path !== '/api/data') {
    json(response, 404, { error: 'not found' })
    return
  }

  // 读写学习数据都需要密钥；未带或错误统一 401，失败过多返回 429
  if (!isAuthorized(request)) {
    if (isRateLimited(clientIp(request))) {
      json(response, 429, { error: 'too many attempts' })
      return
    }
    rejectUnauthorized(response, clientIp(request))
    return
  }

  if (request.method === 'GET') {
    try {
      const state = await readState()
      if (!state) {
        response.writeHead(204, { 'cache-control': 'no-store' })
        response.end()
        return
      }
      json(response, 200, state)
    } catch (error) {
      console.error('[api] 读取数据失败', error)
      json(response, 500, { error: 'read failed' })
    }
    return
  }

  if (request.method === 'PUT') {
    let payload
    try {
      const raw = await readBody(request)
      payload = JSON.parse(raw)
    } catch (error) {
      const status = error?.status ?? 400
      json(response, status, { error: status === 413 ? 'payload too large' : 'invalid json' })
      return
    }

    const data = payload?.data
    if (!validateData(data)) {
      json(response, 400, { error: 'invalid data' })
      return
    }

    try {
      let revision = 0
      const task = (writeChain = writeChain
        .catch(() => {})
        .then(async () => {
          const current = await readState().catch(() => null)
          revision = (current?.revision ?? 0) + 1
          await saveState({ revision, savedAt: new Date().toISOString(), data })
        }))
      await task
      json(response, 200, { ok: true, revision })
    } catch (error) {
      console.error('[api] 保存数据失败', error)
      json(response, 500, { error: 'save failed' })
    }
    return
  }

  json(response, 405, { error: 'method not allowed' })
})

server.listen(PORT, HOST, () => {
  if (!API_TOKEN) {
    console.error('[api] 缺少 API_TOKEN，拒绝启动（fail closed）。请在环境变量或 EnvironmentFile 中配置')
    process.exit(1)
  }
  console.log(`[api] word-adventure sync listening on http://${HOST}:${PORT}, data: ${DATA_FILE}`)
})

function shutdown(signal) {
  console.log(`[api] 收到 ${signal}，正在关闭`)
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(1), 5000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
