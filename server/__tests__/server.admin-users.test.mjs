// @vitest-environment node
/**
 * 管理员用户列表回归：新增「上次登录时间」与「总计闯关数」两列。
 * 独立端口与数据目录，避免与其它服务端测试抢占资源。
 */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const SERVER_DIR = dirname(dirname(fileURLToPath(import.meta.url)))
const PORT = 34571
const BASE = `http://127.0.0.1:${PORT}`
const DATA_DIR = join(tmpdir(), `wa-server-adminusers-${process.pid}`)
const ADMIN_PASSWORD = 'AdminList2026'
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
  throw new Error('用户列表测试服务未能启动')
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

async function login(username, password, ip = '10.31.0.1') {
  const response = await fetch(`${BASE}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify({ username, password }),
  })
  const raw = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
  return { status: response.status, cookie: raw.map((item) => item.split(';')[0]).join('; ') }
}

async function createUser(adminCookie, username, password) {
  const response = await fetch(`${BASE}/api/users`, {
    method: 'POST',
    headers: { cookie: adminCookie, 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  return response.status
}

async function getUsers(adminCookie) {
  const response = await fetch(`${BASE}/api/users`, { headers: { cookie: adminCookie } })
  return { status: response.status, body: await response.json() }
}

function usersOnDisk() {
  return JSON.parse(readFileSync(join(DATA_DIR, 'users.json'), 'utf8')).users
}

function userIdOf(username) {
  return usersOnDisk().find((item) => item.username === username)?.id
}

function writeClears(userId, count) {
  const dir = join(DATA_DIR, 'data')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const levelClears = Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      String(i + 1),
      { stars: 1, bestAccuracy: 1, clearedAt: new Date().toISOString() },
    ]),
  )
  writeFileSync(
    join(dir, `${userId}.json`),
    JSON.stringify({ schemaVersion: 1, levelClears, settings: { startUnit: 1 } }),
    'utf8',
  )
}

describe('管理员用户列表', () => {
  it('列表返回上次登录时间与通关数，未登录/无数据时安全降级', async () => {
    const admin = await login('admin', ADMIN_PASSWORD)
    expect(admin.status).toBe(200)
    expect(await createUser(admin.cookie, 'pupilone', 'pass1234')).toBe(201)
    expect(await createUser(admin.cookie, 'pupiltwo', 'pass1234')).toBe(201)

    // pupilone 通关 3 关，pupiltwo 不写数据文件
    writeClears(userIdOf('pupilone'), 3)

    // 只有 pupilone 登录过
    const pupilLogin = await login('pupilone', 'pass1234')
    expect(pupilLogin.status).toBe(200)

    const list = await getUsers(admin.cookie)
    expect(list.status).toBe(200)

    const one = list.body.users.find((item) => item.username === 'pupilone')
    expect(one).toBeTruthy()
    expect(one.clearedLevels).toBe(3)
    expect(one.lastLoginAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)

    const two = list.body.users.find((item) => item.username === 'pupiltwo')
    expect(two).toBeTruthy()
    expect(two.clearedLevels).toBe(0)
    expect(two.lastLoginAt).toBe('')
  })

  it('管理员本人也能正常列出，不抛错', async () => {
    const admin = await login('admin', ADMIN_PASSWORD)
    const list = await getUsers(admin.cookie)
    expect(list.status).toBe(200)
    const adminRow = list.body.users.find((item) => item.username === 'admin')
    expect(adminRow).toBeTruthy()
    expect(typeof adminRow.clearedLevels).toBe('number')
    expect(adminRow.lastLoginAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })
})
