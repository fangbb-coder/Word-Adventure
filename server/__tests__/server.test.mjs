// @vitest-environment node
/**
 * 服务端认证与同步接口的回归测试：启动真实 server.mjs 子进程，走真实 HTTP。
 * 覆盖本轮修复的四个缺陷：
 *   1. 登录用户名枚举的时序侧信道
 *   2. 限速误伤：细粒度只锁该账号；粗粒度不阻断正确凭据
 *   3. 重置密码必须吊销该账号的旧会话
 *   4. 乐观锁 baseRevision 与 409 冲突
 * 各用例用不同的 x-forwarded-for 隔离限速计数（直连时服务端会采信该头）。
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const SERVER_DIR = dirname(dirname(fileURLToPath(import.meta.url)))
const PORT = 34567
const BASE = 'http://127.0.0.1:' + PORT
const DATA_DIR = join(tmpdir(), 'wa-server-test-' + process.pid)
const ADMIN_PASSWORD = 'AdminTest2026'

let child = null

beforeAll(async () => {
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
    },
    stdio: 'ignore',
  })
  for (let i = 0; i < 100; i++) {
    try {
      const response = await fetch(BASE + '/api/health')
      if (response.ok) return
    } catch {
      // 服务还没起来，继续等
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error('测试服务未能启动')
}, 30000)

afterAll(() => {
  if (child) child.kill('SIGKILL')
  rmSync(DATA_DIR, { recursive: true, force: true })
})

function fakeIp(n) {
  return '10.0.0.' + n
}

async function login(username, password, ip) {
  const response = await fetch(BASE + '/api/login', {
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
  const response = await fetch(BASE + '/api/users', {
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
    nickname: 'test',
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
    dailyTask: { date: '2026-12-05', clearedLevels: 0, claimed: false, earnedPoints: 0 },
    claimedSessions: [],
    customBooks: [],
    settings: { pin: '1234', sound: true, reduceMotion: false, startUnit: 1, autoSpeak: true },
    lastResult: null,
    marker,
  }
}

function usersOnDisk() {
  return JSON.parse(readFileSync(join(DATA_DIR, 'users.json'), 'utf8')).users
}

function dataFileForUsername(username) {
  const user = usersOnDisk().find((item) => item.username === username)
  if (!user) throw new Error('测试用户不存在：' + username)
  return join(DATA_DIR, 'data', user.id + '.json')
}

function faultFile(name) {
  return join(DATA_DIR, name)
}

function rawRequest({ path: requestPath, method = 'GET', headers = {} }) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port: PORT, path: requestPath, method, headers },
      (response) => {
        let body = ''
        response.setEncoding('utf8')
        response.on('data', (chunk) => { body += chunk })
        response.on('end', () => resolve({ status: response.statusCode, body }))
      },
    )
    req.on('error', reject)
    req.end()
  })
}

function dataHeaders(cookie, ip) {
  return {
    cookie,
    'content-type': 'application/json',
    'x-requested-with': 'word-adventure',
    'x-forwarded-for': ip,
  }
}

describe('登录时序', () => {
  it('用户不存在时同样要跑 scrypt，耗时不能明显短于密码错误', async () => {
    const samples = []
    for (let i = 0; i < 3; i++) {
      const started = performance.now()
      await login('ghost-' + i, 'wrongpass', fakeIp(1))
      samples.push(performance.now() - started)
    }
    const median = samples.sort((a, b) => a - b)[1]
    expect(median).toBeGreaterThan(5)
  })
})

describe('登录限速', () => {
  it('同一 IP + 同一用户名连续失败会锁住该组合，同 IP 下其他账号不受影响', async () => {
    const ip = fakeIp(2)
    for (let i = 0; i < 6; i++) {
      const response = await login('victim', 'wrongpass', ip)
      expect(response.status).toBe(401)
    }
    const locked = await login('victim', 'wrongpass', ip)
    expect(locked.status).toBe(429)

    const other = await login('bystander', 'wrongpass', ip)
    expect(other.status).toBe(401)
  })

  it('扫描超限后正确密码仍能登录，错误密码统一回 429', async () => {
    const ip = fakeIp(3)
    const admin = await login('admin', ADMIN_PASSWORD, ip)
    expect(admin.status).toBe(200)
    expect(await createUser(admin.cookie, 'realuser', 'realpass123', ip)).toBe(201)

    for (let i = 0; i < 21; i++) {
      const response = await login('probe-' + i, 'wrongpass', ip)
      expect([401, 429]).toContain(response.status)
    }
    const fresh = await login('fresh-name', 'wrongpass', ip)
    expect(fresh.status).toBe(429)

    const ok = await login('realuser', 'realpass123', ip)
    expect(ok.status).toBe(200)
  })

  // 这个用例要跑 25 次真实 scrypt 登录，耗时天然偏长：单独跑约 2 秒，
  // 与其它测试并行时机器负载高会顶到默认 5 秒上限，因此显式放宽
  it('同一用户名反复输错不会把整个 IP 拖进扫描限速', { timeout: 30000 }, async () => {
    const ip = fakeIp(8)
    const admin = await login('admin', ADMIN_PASSWORD, ip)
    expect(admin.status).toBe(200)
    expect(await createUser(admin.cookie, 'familyuser', 'familypass', ip)).toBe(201)

    // 5 个不同用户名各输错 5 次，共 25 次失败
    for (let name = 0; name < 5; name++) {
      for (let i = 0; i < 5; i++) {
        const response = await login('typo' + name, 'wrongpass', ip)
        expect(response.status).toBe(401)
      }
    }

    // 真实账号的正确密码仍然可以登录
    const ok = await login('familyuser', 'familypass', ip)
    expect(ok.status).toBe(200)
  })

  it('登录成功会清除该 IP 的扫描计数', async () => {
    const ip = fakeIp(4)
    const admin = await login('admin', ADMIN_PASSWORD, ip)
    expect(admin.status).toBe(200)
    expect(await createUser(admin.cookie, 'realuser2', 'realpass123', ip)).toBe(201)

    for (let i = 0; i < 21; i++) {
      await login('probe-' + i, 'wrongpass', ip)
    }
    const fresh = await login('another-new', 'wrongpass', ip)
    expect(fresh.status).toBe(429)

    const ok = await login('realuser2', 'realpass123', ip)
    expect(ok.status).toBe(200)

    const after = await login('yet-another', 'wrongpass', ip)
    expect(after.status).toBe(401)
  })
})

describe('改密与账号删除', () => {
  it('超管重置密码后目标账号的旧会话立即失效，其他账号不受影响', async () => {
    const ip = fakeIp(5)
    const admin = await login('admin', ADMIN_PASSWORD, ip)
    expect(admin.status).toBe(200)
    expect(await createUser(admin.cookie, 'targetuser', 'targetpass', ip)).toBe(201)

    const target = await login('targetuser', 'targetpass', ip)
    expect(target.status).toBe(200)
    const before = await fetch(BASE + '/api/session', { headers: { cookie: target.cookie } })
    expect((await before.json()).authorized).toBe(true)

    const reset = await fetch(BASE + '/api/users/targetuser/password', {
      method: 'POST',
      headers: { cookie: admin.cookie, 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ password: 'newpass123' }),
    })
    expect(reset.status).toBe(200)

    const after = await fetch(BASE + '/api/session', { headers: { cookie: target.cookie } })
    expect((await after.json()).authorized).toBe(false)

    const adminAfter = await fetch(BASE + '/api/session', { headers: { cookie: admin.cookie } })
    expect((await adminAfter.json()).authorized).toBe(true)

    const oldLogin = await login('targetuser', 'targetpass', ip)
    expect(oldLogin.status).toBe(401)
    const newLogin = await login('targetuser', 'newpass123', ip)
    expect(newLogin.status).toBe(200)
  })

  it('删除账号会作废其会话', async () => {
    const ip = fakeIp(6)
    const admin = await login('admin', ADMIN_PASSWORD, ip)
    expect(await createUser(admin.cookie, 'todelete', 'deletepass', ip)).toBe(201)
    const victim = await login('todelete', 'deletepass', ip)
    expect(victim.status).toBe(200)

    const deleted = await fetch(BASE + '/api/users/todelete', {
      method: 'DELETE',
      headers: { cookie: admin.cookie, 'x-forwarded-for': ip },
    })
    expect(deleted.status).toBe(200)

    const after = await fetch(BASE + '/api/session', { headers: { cookie: victim.cookie } })
    expect((await after.json()).authorized).toBe(false)
  })
})

describe('学习数据读写与乐观锁', () => {
  it('baseRevision 不匹配时返回 409，匹配时写入并递增 revision', async () => {
    const ip = fakeIp(7)
    const session = await login('lebao', '1234lebao', ip)
    expect(session.status).toBe(200)
    const headers = {
      cookie: session.cookie,
      'content-type': 'application/json',
      'x-requested-with': 'word-adventure',
      'x-forwarded-for': ip,
    }

    const first = await fetch(BASE + '/api/data', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ data: makeData('a'), baseRevision: 0 }),
    })
    expect(first.status).toBe(200)
    expect((await first.json()).revision).toBe(1)

    const stale = await fetch(BASE + '/api/data', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ data: makeData('b'), baseRevision: 0 }),
    })
    expect(stale.status).toBe(409)
    expect((await stale.json()).revision).toBe(1)

    const fresh = await fetch(BASE + '/api/data', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ data: makeData('c'), baseRevision: 1 }),
    })
    expect(fresh.status).toBe(200)
    expect((await fresh.json()).revision).toBe(2)

    const read = await fetch(BASE + '/api/data', { headers: { cookie: session.cookie } })
    const payload = await read.json()
    expect(payload.revision).toBe(2)
    expect(payload.data.marker).toBe('c')
  })

  it('未登录读写学习数据一律 401', async () => {
    const response = await fetch(BASE + '/api/data')
    expect(response.status).toBe(401)
  })
})

describe('教材设置', () => {
  it('lebao 账号的教材被强制固定为默认册，换其它教材的写入不生效', async () => {
    const ip = fakeIp(9)
    const session = await login('lebao', '1234lebao', ip)
    expect(session.status).toBe(200)
    const headers = {
      cookie: session.cookie,
      'content-type': 'application/json',
      'x-requested-with': 'word-adventure',
      'x-forwarded-for': ip,
    }

    const data = makeData('locked')
    data.settings.textbookId = 'some-other-book-id'
    data.settings.startUnit = 12

    const write = await fetch(BASE + '/api/data', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ data }),
    })
    expect(write.status).toBe(200)

    const read = await fetch(BASE + '/api/data', { headers: { cookie: session.cookie } })
    const payload = await read.json()
    // 教材字段被抹掉：lebao 始终用默认册，学习进度不会因误切换而失效
    expect(payload.data.settings.textbookId).toBeUndefined()
    // 起始单元夹回 1-6（默认册只有 6 个单元）
    expect(payload.data.settings.startUnit).toBe(6)
  })

  it('普通账号可以自由选择教材', async () => {
    const ip = fakeIp(10)
    const admin = await login('admin', ADMIN_PASSWORD, ip)
    expect(admin.status).toBe(200)
    expect(await createUser(admin.cookie, 'textbookuser', 'textbookpass', ip)).toBe(201)

    const session = await login('textbookuser', 'textbookpass', ip)
    expect(session.status).toBe(200)
    const headers = {
      cookie: session.cookie,
      'content-type': 'application/json',
      'x-requested-with': 'word-adventure',
      'x-forwarded-for': ip,
    }

    const data = makeData('free')
    data.settings.textbookId = 'be6e00c8-0068-8453-927f-646f6f753a5a'
    data.settings.startUnit = 3

    const write = await fetch(BASE + '/api/data', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ data }),
    })
    expect(write.status).toBe(200)

    const read = await fetch(BASE + '/api/data', { headers: { cookie: session.cookie } })
    const payload = await read.json()
    expect(payload.data.settings.textbookId).toBe('be6e00c8-0068-8453-927f-646f6f753a5a')
    expect(payload.data.settings.startUnit).toBe(3)
  })
})

describe('畸形请求不会杀死服务进程', () => {
  it('畸形 Cookie 与 Host 都返回正常 HTTP 响应', async () => {
    const session = await rawRequest({ path: '/api/session', headers: { cookie: 'wa_session=%' } })
    expect(session.status).toBe(200)
    expect(JSON.parse(session.body).authorized).toBe(false)

    const health = await rawRequest({ path: '/api/health', headers: { host: '%' } })
    expect(health.status).toBe(200)
    expect(JSON.parse(health.body).ok).toBe(true)

    const alive = await fetch(BASE + '/api/health')
    expect(alive.status).toBe(200)
  })
})

describe('账号并发与落盘失败', () => {
  it('并发创建同名账号只有一个成功，users.json 中只有一条', async () => {
    const ip = fakeIp(11)
    const admin = await login('admin', ADMIN_PASSWORD, ip)
    expect(admin.status).toBe(200)
    const statuses = await Promise.all(
      Array.from({ length: 8 }, () => createUser(admin.cookie, 'same_name', 'samepass123', ip)),
    )
    expect(statuses.filter((status) => status === 201)).toHaveLength(1)
    expect(statuses.filter((status) => status === 409)).toHaveLength(7)
    expect(usersOnDisk().filter((user) => user.username === 'same_name')).toHaveLength(1)
  })

  it('users.json 写失败时创建会回滚，故障移除后可重新创建', async () => {
    const ip = fakeIp(12)
    const admin = await login('admin', ADMIN_PASSWORD, ip)
    expect(admin.status).toBe(200)
    const fault = faultFile('users_write')
    writeFileSync(fault, '1')
    let failed
    try {
      failed = await createUser(admin.cookie, 'faultcreate', 'faultpass123', ip)
    } finally {
      rmSync(fault, { force: true })
    }
    expect(failed).toBe(500)
    expect(usersOnDisk().some((user) => user.username === 'faultcreate')).toBe(false)
    expect(await createUser(admin.cookie, 'faultcreate', 'faultpass123', ip)).toBe(201)
  })

  it('重置密码写失败时恢复旧密码哈希，不会返回假成功', async () => {
    const ip = fakeIp(13)
    const admin = await login('admin', ADMIN_PASSWORD, ip)
    expect(admin.status).toBe(200)
    expect(await createUser(admin.cookie, 'faultreset', 'oldpass123', ip)).toBe(201)

    const fault = faultFile('users_write')
    writeFileSync(fault, '1')
    let resetStatus
    try {
      const response = await fetch(BASE + '/api/users/faultreset/password', {
        method: 'POST',
        headers: { cookie: admin.cookie, 'content-type': 'application/json', 'x-forwarded-for': ip },
        body: JSON.stringify({ password: 'newpass123' }),
      })
      resetStatus = response.status
    } finally {
      rmSync(fault, { force: true })
    }
    expect(resetStatus).toBe(500)
    expect((await login('faultreset', 'oldpass123', ip)).status).toBe(200)
    expect((await login('faultreset', 'newpass123', ip)).status).toBe(401)
  })

  it('删除用户写失败时恢复账号，故障移除后可正常删除', async () => {
    const ip = fakeIp(14)
    const admin = await login('admin', ADMIN_PASSWORD, ip)
    expect(admin.status).toBe(200)
    expect(await createUser(admin.cookie, 'faultdelete', 'deletepass123', ip)).toBe(201)

    const fault = faultFile('users_write')
    writeFileSync(fault, '1')
    let deleteStatus
    try {
      const response = await fetch(BASE + '/api/users/faultdelete', {
        method: 'DELETE',
        headers: { cookie: admin.cookie, 'x-forwarded-for': ip },
      })
      deleteStatus = response.status
    } finally {
      rmSync(fault, { force: true })
    }
    expect(deleteStatus).toBe(500)
    expect(usersOnDisk().some((user) => user.username === 'faultdelete')).toBe(true)

    const retry = await fetch(BASE + '/api/users/faultdelete', {
      method: 'DELETE',
      headers: { cookie: admin.cookie, 'x-forwarded-for': ip },
    })
    expect(retry.status).toBe(200)
    expect(usersOnDisk().some((user) => user.username === 'faultdelete')).toBe(false)
  })
})

describe('损坏学习数据保护', () => {
  it('损坏 JSON 不会被当成空数据覆盖，也不会污染上一份好备份', async () => {
    const ip = fakeIp(15)
    const admin = await login('admin', ADMIN_PASSWORD, ip)
    expect(admin.status).toBe(200)
    expect(await createUser(admin.cookie, 'corruptuser', 'corruptpass123', ip)).toBe(201)
    const session = await login('corruptuser', 'corruptpass123', ip)
    expect(session.status).toBe(200)
    const headers = dataHeaders(session.cookie, ip)

    const first = await fetch(BASE + '/api/data', {
      method: 'PUT', headers,
      body: JSON.stringify({ data: makeData('good-1'), baseRevision: 0 }),
    })
    expect(first.status).toBe(200)
    const second = await fetch(BASE + '/api/data', {
      method: 'PUT', headers,
      body: JSON.stringify({ data: makeData('good-2'), baseRevision: 1 }),
    })
    expect(second.status).toBe(200)

    const file = dataFileForUsername('corruptuser')
    const backupBefore = readFileSync(file + '.bak', 'utf8')
    writeFileSync(file, '{bad json', 'utf8')

    const put = await fetch(BASE + '/api/data', {
      method: 'PUT', headers,
      body: JSON.stringify({ data: makeData('attempt'), baseRevision: 2 }),
    })
    expect(put.status).toBe(500)
    expect(readFileSync(file, 'utf8')).toBe('{bad json')
    expect(readFileSync(file + '.bak', 'utf8')).toBe(backupBefore)
    expect(existsSync(file + '.corrupt')).toBe(true)

    const imported = await fetch(BASE + '/api/data/import', {
      method: 'POST', headers,
      body: JSON.stringify({ data: makeData('import-attempt') }),
    })
    expect(imported.status).toBe(500)
    expect(readFileSync(file + '.bak', 'utf8')).toBe(backupBefore)
  })
})

describe('导入备份的教材固定', () => {
  it('lebao 通过 import 写入的教材设置同样会被纠正', async () => {
    const ip = fakeIp(16)
    const session = await login('lebao', '1234lebao', ip)
    expect(session.status).toBe(200)
    const headers = dataHeaders(session.cookie, ip)
    const data = makeData('import-locked')
    data.settings.textbookId = 'some-other-book-id'
    data.settings.startUnit = 12

    const imported = await fetch(BASE + '/api/data/import', {
      method: 'POST', headers,
      body: JSON.stringify({ data }),
    })
    expect(imported.status).toBe(200)

    const read = await fetch(BASE + '/api/data', { headers: { cookie: session.cookie } })
    const payload = await read.json()
    expect(payload.data.settings.textbookId).toBeUndefined()
    expect(payload.data.settings.startUnit).toBe(6)
  })
})
