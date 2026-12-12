// @vitest-environment node
/** 自助注册真实 HTTP 回归：独立端口与临时数据目录，不接触开发或线上用户数据。 */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const SERVER_DIR = dirname(dirname(fileURLToPath(import.meta.url)))
const PORT = 34572
const BASE = `http://127.0.0.1:${PORT}`
const DATA_DIR = join(tmpdir(), `wa-server-registration-${process.pid}`)
const LIMITS_FILE = join(DATA_DIR, 'registration-limits.json')
let child = null

async function startServer() {
  child = spawn(process.execPath, [join(SERVER_DIR, 'server.mjs')], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      DATA_DIR,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      ADMIN_PASSWORD: 'AdminRegister2026',
      CHILD_PASSWORD: '1234lebao',
      WA_TEST_FAULT_DIR: DATA_DIR,
      SCRYPT_MAX_CONCURRENCY: '2',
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
  throw new Error('注册测试服务未能启动')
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

async function register(username, password, ip = '10.40.0.1', extraHeaders = {}) {
  const response = await fetch(`${BASE}/api/register`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-requested-with': 'word-adventure',
      'x-forwarded-for': ip,
      ...extraHeaders,
    },
    body: JSON.stringify({ username, password }),
  })
  const raw = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
  let body = null
  try {
    body = await response.json()
  } catch {
    body = null
  }
  return {
    status: response.status,
    body,
    cookie: raw.map((item) => item.split(';')[0]).join('; '),
    setCookie: raw.join('; '),
  }
}

function usersOnDisk() {
  return JSON.parse(readFileSync(join(DATA_DIR, 'users.json'), 'utf8')).users
}

async function login(username, password, ip) {
  const response = await fetch(`${BASE}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
    body: JSON.stringify({ username, password }),
  })
  return response.status
}

describe('自助注册账号与安全边界', () => {
  it('合法注册只创建普通账号、签发会话且学习数据为空', async () => {
    const result = await register('newstudent', 'abc123', '10.40.1.1')
    expect(result.status).toBe(201)
    expect(result.body.user).toEqual({ username: 'newstudent', role: 'user', createdAt: expect.any(String), lastLoginAt: expect.any(String) })
    expect(result.body.user.passwordHash).toBeUndefined()
    expect(result.body.user.salt).toBeUndefined()
    expect(result.setCookie).toContain('wa_session=')
    expect(result.setCookie).toContain('HttpOnly')
    expect(result.setCookie).toContain('SameSite=Strict')

    const data = await fetch(`${BASE}/api/data`, { headers: { cookie: result.cookie } })
    expect(data.status).toBe(204)
    const saved = usersOnDisk().find((item) => item.username === 'newstudent')
    expect(saved.role).toBe('user')
    expect(saved.passwordHash).not.toContain('abc123')
    expect(saved.password).toBeUndefined()
  })

  it('密码必须恰好 6 位且同时包含 ASCII 字母和数字', async () => {
    const invalid = ['a1', 'abcde12', 'abcdef', '123456', 'ab 123', 'ab中文1', 'abc12!']
    for (let index = 0; index < invalid.length; index += 1) {
      const result = await register(`badpass${index}`, invalid[index], `10.40.2.${index + 1}`)
      expect(result.status).toBe(400)
      expect(result.body.code).toBe('invalid-password')
    }
    expect(usersOnDisk().some((item) => item.username.startsWith('badpass'))).toBe(false)
  })

  it('用户名不区分大小写查重，且不泄露明确的账号存在错误', async () => {
    expect((await register('CaseChild', 'abc123', '10.40.3.1')).status).toBe(201)
    const duplicate = await register('casechild', 'xyz789', '10.40.3.2')
    expect(duplicate.status).toBe(409)
    expect(duplicate.body.code).toBe('registration-failed')
    expect(JSON.stringify(duplicate.body)).not.toContain('exists')
  })

  it('并发同名注册只能成功一个', async () => {
    const results = await Promise.all([
      register('samechild', 'abc123', '10.40.4.1'),
      register('SameChild', 'xyz789', '10.40.4.2'),
    ])
    expect(results.map((item) => item.status).sort()).toEqual([201, 409])
    expect(usersOnDisk().filter((item) => item.username.toLowerCase() === 'samechild')).toHaveLength(1)
  })

  it('注册请求要求 JSON、自定义头和同源 Origin', async () => {
    const badOrigin = await register('originchild', 'abc123', '10.40.5.1', { origin: 'https://evil.example' })
    expect(badOrigin.status).toBe(403)

    const noClientHeader = await fetch(`${BASE}/api/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.40.5.2' },
      body: JSON.stringify({ username: 'headerchild', password: 'abc123' }),
    })
    expect(noClientHeader.status).toBe(403)

    const wrongType = await fetch(`${BASE}/api/register`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain', 'x-requested-with': 'word-adventure', 'x-forwarded-for': '10.40.5.3' },
      body: JSON.stringify({ username: 'typechild', password: 'abc123' }),
    })
    expect(wrongType.status).toBe(415)
  })

  it('既有账号记录和学习数据不因注册发生变化', async () => {
    const beforeUsers = usersOnDisk()
    const lebao = beforeUsers.find((item) => item.username === 'lebao')
    const dataFile = join(DATA_DIR, 'data', `${lebao.id}.json`)
    const originalData = JSON.stringify({ data: { marker: 'keep-existing-data' }, revision: 7 })
    writeFileSync(dataFile, originalData, 'utf8')

    expect((await register('laterchild', 'abc123', '10.40.6.1')).status).toBe(201)
    const afterLebao = usersOnDisk().find((item) => item.username === 'lebao')
    expect(afterLebao).toEqual(lebao)
    expect(readFileSync(dataFile, 'utf8')).toBe(originalData)
  })
})

describe('同一 IP 每日注册限制', () => {
  it('同一 IP 当天最多成功两个，第三个返回安全策略提示，其他 IP 不受影响', async () => {
    const ip = '10.41.0.1'
    expect((await register('dailyone', 'abc123', ip)).status).toBe(201)
    expect((await register('dailytwo', 'abc123', ip)).status).toBe(201)
    const third = await register('dailythree', 'abc123', ip)
    expect(third.status).toBe(429)
    expect(third.body.code).toBe('daily-limit')
    expect(third.body.error).toContain('明天')
    expect((await register('othernetwork', 'abc123', '10.41.0.2')).status).toBe(201)
    expect(usersOnDisk().some((item) => item.username === 'dailythree')).toBe(false)
  })

  it('失败注册不占成功名额，并发请求也不能超过两个', async () => {
    const ip = '10.41.1.1'
    expect((await register('invalidfirst', '123456', ip)).status).toBe(400)
    expect((await register('CaseChild', 'abc123', ip)).status).toBe(409)
    const results = await Promise.all([
      register('concurrentone', 'abc123', ip),
      register('concurrenttwo', 'abc123', ip),
      register('concurrentthree', 'abc123', ip),
    ])
    expect(results.filter((item) => item.status === 201)).toHaveLength(2)
    expect(results.filter((item) => item.status === 429)).toHaveLength(1)
  })

  it('伪造 X-Forwarded-For 前缀不能绕过每日限额', async () => {
    // Caddy 会把真实客户端地址追加到链尾；只有链尾可信，前缀可由客户端随意伪造
    const real = '10.43.0.1'
    expect((await register('xffone', 'abc123', `1.1.1.1, ${real}`)).status).toBe(201)
    expect((await register('xfffftwo', 'abc123', `2.2.2.2, ${real}`)).status).toBe(201)
    const third = await register('xffthree', 'abc123', `3.3.3.3, ${real}`)
    expect(third.status).toBe(429)
    expect(third.body.code).toBe('daily-limit')
  })

  it('用户写盘失败会回滚账号和名额，修复后仍可注册两个', async () => {
    const ip = '10.41.2.1'
    writeFileSync(join(DATA_DIR, 'users_write'), 'inject')
    const failed = await register('writefailure', 'abc123', ip)
    expect(failed.status).toBe(500)
    expect(usersOnDisk().some((item) => item.username === 'writefailure')).toBe(false)
    rmSync(join(DATA_DIR, 'users_write'), { force: true })

    expect((await register('afterfailure1', 'abc123', ip)).status).toBe(201)
    expect((await register('afterfailure2', 'abc123', ip)).status).toBe(201)
    expect((await register('afterfailure3', 'abc123', ip)).status).toBe(429)
  })

  it('服务重启后当日名额和账号仍有效，跨自然日后重新计数', async () => {
    const ip = '10.41.3.1'
    expect((await register('restartone', 'abc123', ip)).status).toBe(201)
    expect((await register('restarttwo', 'abc123', ip)).status).toBe(201)
    await stopServer()
    await startServer()
    expect((await register('restartthree', 'abc123', ip)).status).toBe(429)
    expect(await login('restartone', 'abc123', '10.41.3.2')).toBe(200)

    const limits = JSON.parse(readFileSync(LIMITS_FILE, 'utf8'))
    limits.day = '2000-01-01'
    writeFileSync(LIMITS_FILE, JSON.stringify(limits), 'utf8')
    await stopServer()
    await startServer()
    expect((await register('nextdaychild', 'abc123', ip)).status).toBe(201)
  })
})
