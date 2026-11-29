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
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const HOST = process.env.HOST ?? '127.0.0.1'
const PORT = Number(process.env.PORT ?? 3001)
const DATA_DIR = process.env.DATA_DIR ?? '/var/lib/word-adventure'
const DATA_FILE = join(DATA_DIR, 'data.json')
const MAX_BODY_BYTES = 2 * 1024 * 1024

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
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      json(response, 400, { error: 'data must be an object' })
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
  console.log(`[api] word-adventure sync listening on http://${HOST}:${PORT}, data: ${DATA_FILE}`)
})

function shutdown(signal) {
  console.log(`[api] 收到 ${signal}，正在关闭`)
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(1), 5000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
