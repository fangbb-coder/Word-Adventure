#!/usr/bin/env node
/**
 * 本地联调服务器：静态托管 dist/，并把 /api/* 反向代理到同步服务。
 *
 * 用途：改动前端后先在本地跑一遍完整闭环（学习 → 结算 → 宠物 → 同步），
 * 不必部署到服务器就能验证。
 *
 * 用法：
 *   1) 终端 A：$env:SYNC_CODE='至少16位口令'; node server/server.mjs
 *   2) npm run build
 *   3) node scripts/serve-local.mjs          # 默认 http://127.0.0.1:5173
 */
import { createServer } from 'node:http'
import { createReadStream, statSync } from 'node:fs'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = resolve(join(ROOT, 'dist'))
const PORT = Number(process.env.PORT ?? 5173)
const HOST = process.env.HOST ?? '127.0.0.1'
const API_TARGET = process.env.API_TARGET ?? 'http://127.0.0.1:3001'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
}

/** 把 /api/* 转发给同步服务 */
function proxy(request, response) {
  const target = new URL(request.url ?? '/', API_TARGET)
  const chunks = []
  request.on('data', (chunk) => chunks.push(chunk))
  request.on('end', async () => {
    try {
      const upstream = await fetch(target, {
        method: request.method,
        headers: { ...request.headers, host: new URL(API_TARGET).host },
        body: ['GET', 'HEAD'].includes(request.method) ? undefined : Buffer.concat(chunks),
      })
      const headers = {}
      upstream.headers.forEach((value, key) => {
        if (key !== 'content-encoding' && key !== 'transfer-encoding') headers[key] = value
      })
      response.writeHead(upstream.status, headers)
      response.end(Buffer.from(await upstream.arrayBuffer()))
    } catch (error) {
      response.writeHead(502, { 'content-type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify({ error: String(error) }))
    }
  })
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
  if (url.pathname.startsWith('/api/')) {
    proxy(request, response)
    return
  }

  // 静态文件：找不到就回退 index.html（SPA 路由）
  const relative = decodeURIComponent(url.pathname).replace(/^[/\\]+/, '')
  let filePath = resolve(join(DIST, normalize(relative)))
  if (!filePath.startsWith(DIST)) filePath = join(DIST, 'index.html')
  try {
    if (statSync(filePath).isDirectory()) filePath = join(filePath, 'index.html')
  } catch {
    filePath = join(DIST, 'index.html')
  }

  try {
    statSync(filePath)
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('dist 不存在，请先执行 npm run build')
    return
  }

  response.writeHead(200, {
    'content-type': MIME[extname(filePath)] ?? 'application/octet-stream',
    'cache-control': 'no-store',
  })
  createReadStream(filePath).pipe(response)
})

server.listen(PORT, HOST, () => {
  console.log(`[local] 静态站点 + /api 代理: http://${HOST}:${PORT}  (dist=${DIST}, api=${API_TARGET})`)
})
