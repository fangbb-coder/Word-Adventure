#!/usr/bin/env node
/**
 * Word Adventure 学习数据同步服务
 *
 * 零依赖 Node HTTP 服务，部署在 Caddy 之后（127.0.0.1:3001）。
 * 仅面向单个家庭账号场景：服务器保存一份全量数据，前端以 updatedAt 判断新旧。
 *
 * 认证方式：同步口令只存在服务端（SYNC_CODE），前端通过 POST /api/session 校验一次，
 * 成功后由服务端下发 HttpOnly + SameSite=Strict 的会话 Cookie；前端产物中不包含任何密钥。
 *
 * 接口：
 *   GET    /api/health   → { ok: true }
 *   POST   /api/session  → 请求体 { code }，校验口令并下发会话 Cookie
 *   GET    /api/session  → { authorized: boolean }
 *   DELETE /api/session  → 注销当前会话
 *   GET    /api/data     → 有数据时 { data, revision }；无数据时 204
 *   PUT    /api/data     → 请求体 { data }，落盘后返回 { ok: true, revision }
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'

const HOST = process.env.HOST ?? '127.0.0.1'
const PORT = Number(process.env.PORT ?? 3001)
const DATA_DIR = process.env.DATA_DIR ?? '/var/lib/word-adventure'
const DATA_FILE = join(DATA_DIR, 'data.json')
const SESSION_FILE = join(DATA_DIR, 'sessions.json')
const MAX_BODY_BYTES = 2 * 1024 * 1024
/** 同步口令：仅存于服务端 EnvironmentFile（0600 root），绝不下发给浏览器 */
const SYNC_CODE = process.env.SYNC_CODE ?? ''
/** 会话有效期 180 天，设备授权一次后日常无感 */
const SESSION_TTL_MS = 180 * 24 * 60 * 60 * 1000
const COOKIE_NAME = 'wa_session'
/** 只接受这个自定义请求头，配合 SameSite=Strict 阻断跨站写入 */
const CLIENT_HEADER = 'word-adventure'
/** 允许的客户端时间漂移；超过即拒绝，防止用远期 updatedAt 压制真实数据 */
const MAX_FUTURE_SKEW_MS = 10 * 60 * 1000
/** 登录失败限速：每个 IP 在时间窗口内最多失败次数，超出即 429 */
const LOGIN_LIMIT = 5
const LOGIN_WINDOW_MS = 5 * 60 * 1000
const MAX_SESSIONS = 50

const loginFailures = new Map()
/** token → 过期时间戳 */
const sessions = new Map()

/** 时间恒定比较；先做哈希，长度不一致也不会泄露信息 */
function codeMatches(provided) {
  if (!SYNC_CODE) return false
  const a = createHash('sha256').update(String(provided)).digest()
  const b = createHash('sha256').update(SYNC_CODE).digest()
  return timingSafeEqual(a, b)
}

function clientIp(request) {
  const forwarded = request.headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.length > 0) return forwarded.split(',')[0].trim()
  return request.socket.remoteAddress ?? 'unknown'
}

function registerLoginFailure(ip) {
  const now = Date.now()
  const record = loginFailures.get(ip)
  if (!record || now > record.resetAt) {
    loginFailures.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS })
    return
  }
  record.count += 1
}

function isLoginRateLimited(ip) {
  const record = loginFailures.get(ip)
  return Boolean(record && record.count > LOGIN_LIMIT && Date.now() <= record.resetAt)
}

function readCookie(request, name) {
  const header = request.headers.cookie
  if (!header) return ''
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim())
  }
  return ''
}

/** 返回有效会话 token；过期会话顺手清理 */
function currentSession(request) {
  const token = readCookie(request, COOKIE_NAME)
  if (!token) return ''
  const expiresAt = sessions.get(token)
  if (!expiresAt) return ''
  if (expiresAt <= Date.now()) {
    sessions.delete(token)
    persistSessions()
    return ''
  }
  return token
}

function pruneSessions() {
  const now = Date.now()
  for (const [token, expiresAt] of sessions) {
    if (expiresAt <= now) sessions.delete(token)
  }
  // 超出上限时丢弃最早写入的会话，避免会话文件无限增长
  while (sessions.size > MAX_SESSIONS) {
    const oldest = sessions.keys().next().value
    if (!oldest) break
    sessions.delete(oldest)
  }
}

let sessionSaveChain = Promise.resolve()

function persistSessions() {
  const payload = JSON.stringify({ tokens: Object.fromEntries(sessions) })
  sessionSaveChain = sessionSaveChain
    .catch(() => {})
    .then(async () => {
      await mkdir(DATA_DIR, { recursive: true })
      const tmp = `${SESSION_FILE}.${process.pid}.tmp`
      await writeFile(tmp, payload, 'utf8')
      await rename(tmp, SESSION_FILE)
    })
    .catch((error) => console.error('[api] 保存会话失败', error))
}

async function loadSessions() {
  try {
    const raw = await readFile(SESSION_FILE, 'utf8')
    const parsed = JSON.parse(raw)
    const now = Date.now()
    for (const [token, expiresAt] of Object.entries(parsed?.tokens ?? {})) {
      if (typeof token === 'string' && token.length >= 32 && Number.isFinite(expiresAt) && expiresAt > now) {
        sessions.set(token, Number(expiresAt))
      }
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') console.error('[api] 读取会话失败', error)
  }
}

/** 写入串行化，避免并发 PUT 交错覆盖 */
let writeChain = Promise.resolve()

function json(response, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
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
  // 覆盖前保留上一版，误写/投毒时可人工回滚
  try {
    await copyFile(DATA_FILE, `${DATA_FILE}.bak`)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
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
  // updatedAt 是同步时序判断依据，必须是能被解析的时间戳，且不允许未来时间（防投毒）
  if (typeof data.updatedAt !== 'string') return false
  const updatedAt = Date.parse(data.updatedAt)
  if (Number.isNaN(updatedAt) || updatedAt > Date.now() + MAX_FUTURE_SKEW_MS) return false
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
  const ip = clientIp(request)

  if (path === '/api/health') {
    if (request.method !== 'GET') {
      json(response, 405, { error: 'method not allowed' })
      return
    }
    json(response, 200, { ok: true })
    return
  }

  if (path === '/api/session') {
    if (request.method === 'POST') {
      if (isLoginRateLimited(ip)) {
        json(response, 429, { error: 'too many attempts' })
        return
      }
      let code = ''
      try {
        const payload = JSON.parse(await readBody(request))
        code = typeof payload?.code === 'string' ? payload.code : ''
      } catch {
        json(response, 400, { error: 'invalid json' })
        return
      }
      if (!codeMatches(code)) {
        registerLoginFailure(ip)
        console.warn(`[api] 同步口令校验失败 ip=${ip}`)
        json(response, 401, { error: 'unauthorized' })
        return
      }
      const token = randomBytes(32).toString('hex')
      sessions.set(token, Date.now() + SESSION_TTL_MS)
      pruneSessions()
      persistSessions()
      loginFailures.delete(ip)
      console.log(`[api] 设备授权成功 ip=${ip}`)
      json(
        response,
        200,
        { ok: true },
        {
          'set-cookie': `${COOKIE_NAME}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(
            SESSION_TTL_MS / 1000,
          )}`,
        },
      )
      return
    }

    if (request.method === 'GET') {
      json(response, 200, { authorized: Boolean(currentSession(request)) })
      return
    }

    if (request.method === 'DELETE') {
      const token = currentSession(request)
      if (token) {
        sessions.delete(token)
        persistSessions()
      }
      json(response, 200, { ok: true }, {
        'set-cookie': `${COOKIE_NAME}=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0`,
      })
      return
    }

    json(response, 405, { error: 'method not allowed' })
    return
  }

  if (path !== '/api/data') {
    json(response, 404, { error: 'not found' })
    return
  }

  // 读写学习数据都必须持有有效会话 Cookie
  if (!currentSession(request)) {
    json(response, 401, { error: 'unauthorized' })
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
    // 自定义请求头 + SameSite=Strict：阻断跨站写入
    if (request.headers['x-requested-with'] !== CLIENT_HEADER) {
      json(response, 403, { error: 'forbidden' })
      return
    }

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
      console.log(`[api] 保存数据 ip=${ip} revision=${revision}`)
      json(response, 200, { ok: true, revision })
    } catch (error) {
      console.error('[api] 保存数据失败', error)
      json(response, 500, { error: 'save failed' })
    }
    return
  }

  json(response, 405, { error: 'method not allowed' })
})

if (!SYNC_CODE || SYNC_CODE.length < 16) {
  console.error('[api] 缺少 SYNC_CODE（至少 16 位），拒绝启动（fail closed）。请在 EnvironmentFile 中配置')
  process.exit(1)
}

await loadSessions()

server.listen(PORT, HOST, () => {
  console.log(`[api] word-adventure sync listening on http://${HOST}:${PORT}, data: ${DATA_FILE}`)
})

function shutdown(signal) {
  console.log(`[api] 收到 ${signal}，正在关闭`)
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(1), 5000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
