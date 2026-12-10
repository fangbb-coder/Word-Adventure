// @vitest-environment node
/**
 * 服务端安全回归测试：独立端口与数据目录，避免与 server.test.mjs 抢占资源。
 * 覆盖：
 * 1. 改密与旧密码登录并发时，旧登录不能在改密后建立有效会话；
 * 2. 账号删除后，已认证但延迟结束请求体的导入请求不能重建数据；
 * 3. 改密后会话落盘失败，服务重启时旧会话不能凭磁盘记录复活。
 */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const SERVER_DIR = dirname(dirname(fileURLToPath(import.meta.url)))
const PORT = 34569
const BASE = `http://127.0.0.1:${PORT}`
const DATA_DIR = join(tmpdir(), `wa-server-security-${process.pid}`)
const ADMIN_PASSWORD = 'AdminSecurity2026'
let child = null

async function startServer() {
  child = spawn(process.execPath, [join(SERVER_DIR, 'server.mjs')], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      DATA_DIR,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      ADMIN_PASSWORD,
      CHILD_PASSWORD: '1234lebao',
      WA_TEST_FAULT_DIR: DATA_DIR,
      SCRYPT_MAX_CONCURRENCY: '1',
    },
    stdio: 'ignore',
  })
  for (let i = 0; i < 100; i += 1) {
    try {
      const response = await fetch(`${BASE}/api/health`)
      if (response.ok) return
    } catch {
      // 等待实例启动
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error('安全测试服务未能启动')
}

async function stopServer() {
  if (!child) return
  const exited = once(child, 'exit')
  child.kill('SIGKILL')
  await exited
  child = null
}

beforeAll(startServer, 30000)
afterAll(async () => {
  await stopServer()
  rmSync(DATA_DIR, { recursive: true, force: true })
})

async function login(username, password, ip) {
  const response = await fetch(`${BASE}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify({ username, password }),
  })
  const raw = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
  return {
    status: response.status,
    cookie: raw.map((item) => item.split(';')[0]).join('; '),
  }
}

async function createUser(adminCookie, username, password, ip) {
  const response = await fetch(`${BASE}/api/users`, {
    method: 'POST',
    headers: { cookie: adminCookie, 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify({ username, password }),
  })
  return response.status
}

function makeData(marker) {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    nickname: 'security-test',
    level: 1,
    xp: 0,
    coins: 0,
    inventory: {},
    totalFeeds: 0,
    streak: 0,
    lastStudyDate: '',
    pet: { name: 'fox', level: 1, xp: 0, fullness: 0, lastFedAt: '' },
    levelClears: {},
    wordProgress: {},
    wrongBook: [],
    dailyTask: { date: '2026-12-10', clearedLevels: 0, claimed: false, earnedPoints: 0 },
    claimedSessions: [],
    customBooks: [],
    settings: { pin: '', parentPinSet: false, sound: true, reduceMotion: false, startUnit: 1, autoSpeak: true },
    lastResult: null,
    marker,
  }
}

function usersOnDisk() {
  return JSON.parse(readFileSync(join(DATA_DIR, 'users.json'), 'utf8')).users
}

describe('服务端安全回归', () => {
  it('改密完成后，改密前开始的旧密码登录不能建立有效会话', async () => {
    const ip = '10.20.0.2'
    const admin = await login('admin', ADMIN_PASSWORD, ip)
    expect(await createUser(admin.cookie, 'passwordracer', 'oldpass123', ip)).toBe(201)

    const blocker = login('ghost', 'wrong-pass', '10.20.0.20')
    await new Promise((resolve) => setTimeout(resolve, 10))
    const resetPromise = fetch(`${BASE}/api/users/passwordracer/password`, {
      method: 'POST',
      headers: { cookie: admin.cookie, 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ password: 'newpass123' }),
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const oldLoginPromise = login('passwordracer', 'oldpass123', ip)
    await blocker
    const reset = await resetPromise
    const oldLogin = await oldLoginPromise
    expect(reset.status).toBe(200)

    expect(oldLogin.status).toBe(401)
    if (oldLogin.cookie) {
      const session = await fetch(`${BASE}/api/session`, { headers: { cookie: oldLogin.cookie } })
      expect((await session.json()).authorized).toBe(false)
    }
  })

  it('账号删除后，延迟结束请求体的导入请求不能重建学习数据', async () => {
    const ip = '10.20.0.3'
    const admin = await login('admin', ADMIN_PASSWORD, ip)
    expect(await createUser(admin.cookie, 'deleteimport', 'deletepass', ip)).toBe(201)
    const victim = await login('deleteimport', 'deletepass', ip)
    const initial = await fetch(`${BASE}/api/data`, {
      method: 'PUT',
      headers: {
        cookie: victim.cookie,
        'content-type': 'application/json',
        'x-requested-with': 'word-adventure',
        'x-forwarded-for': ip,
      },
      body: JSON.stringify({ data: makeData('before-delete'), baseRevision: 0 }),
    })
    expect(initial.status).toBe(200)
    const userId = usersOnDisk().find((user) => user.username === 'deleteimport').id
    const dataFile = join(DATA_DIR, 'data', `${userId}.json`)
    const body = JSON.stringify({ data: makeData('after-delete') })

    let pendingRequest
    const pendingResponse = new Promise((resolve, reject) => {
      pendingRequest = httpRequest(
        {
          host: '127.0.0.1',
          port: PORT,
          path: '/api/data/import',
          method: 'POST',
          headers: {
            cookie: victim.cookie,
            'content-type': 'application/json',
            'x-requested-with': 'word-adventure',
            'x-forwarded-for': ip,
            'content-length': Buffer.byteLength(body),
          },
        },
        (response) => {
          let responseBody = ''
          response.setEncoding('utf8')
          response.on('data', (chunk) => { responseBody += chunk })
          response.on('end', () => resolve({ status: response.statusCode, body: responseBody }))
        },
      )
      pendingRequest.on('error', reject)
      pendingRequest.flushHeaders()
    })
    await new Promise((resolve) => setTimeout(resolve, 50))

    const deleted = await fetch(`${BASE}/api/users/deleteimport`, {
      method: 'DELETE',
      headers: { cookie: admin.cookie, 'x-forwarded-for': ip },
    })
    expect(deleted.status).toBe(200)
    expect(existsSync(dataFile)).toBe(false)
    pendingRequest.end(body)
    const put = await pendingResponse

    expect(put.status).toBe(401)
    expect(existsSync(dataFile)).toBe(false)
  })

  it('改密时会话落盘失败，服务重启后旧会话不能复活', async () => {
    const ip = '10.20.0.4'
    const admin = await login('admin', ADMIN_PASSWORD, ip)
    expect(await createUser(admin.cookie, 'sessionfault', 'oldpass123', ip)).toBe(201)
    const target = await login('sessionfault', 'oldpass123', ip)
    expect(target.status).toBe(200)

    const fault = join(DATA_DIR, 'sessions_write')
    writeFileSync(fault, '1')
    let reset
    try {
      reset = await fetch(`${BASE}/api/users/sessionfault/password`, {
        method: 'POST',
        headers: { cookie: admin.cookie, 'content-type': 'application/json', 'x-forwarded-for': ip },
        body: JSON.stringify({ password: 'newpass123' }),
      })
    } finally {
      rmSync(fault, { force: true })
    }
    expect(reset.status).toBe(500)

    await stopServer()
    await startServer()
    const revived = await fetch(`${BASE}/api/session`, { headers: { cookie: target.cookie } })
    expect((await revived.json()).authorized).toBe(false)
  }, 30000)
})
