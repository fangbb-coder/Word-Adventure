#!/usr/bin/env node
/**
 * Fox Words 学习数据服务（多用户版）
 *
 * 零依赖 Node HTTP 服务，部署在 Caddy 之后（127.0.0.1:3001）。
 * 每个用户拥有独立的账号与独立的学习数据文件，登录后只能读写自己的数据。
 *
 * 账号体系：
 *   - 密码使用 scrypt + 随机盐哈希后保存在 users.json，绝不明文落盘
 *   - 登录成功下发 HttpOnly + SameSite=Strict 的会话 Cookie，前端拿不到任何凭据
 *   - 超级管理员（admin）可以在用户管理页创建新的普通用户
 *
 * 首次启动（users.json 不存在时）自动创建：
 *   - 超级管理员 admin：口令优先取 ADMIN_PASSWORD；未设置时随机生成并打印在启动日志里
 *   - 学习账号 lebao：口令取 CHILD_PASSWORD，默认 1234lebao（生产环境请显式设置）
 *   并把旧的单用户 data.json 复制为 lebao 的数据（迁移确认后归档为 data.json.archived）
 *
 * 接口：
 *   GET    /api/health        → { ok: true }
 *   POST   /api/login         → 请求体 { username, password }，登录并下发会话 Cookie
 *   GET    /api/session       → { authorized, user? }
 *   DELETE /api/session       → 退出登录
 *   GET    /api/users         → 用户列表（仅超级管理员）
 *   POST   /api/users         → 创建普通用户（仅超级管理员）
 *   POST   /api/users/:username/password → 重置指定账号密码（仅超级管理员，同时吊销该账号旧会话）
 *   DELETE /api/users/:username → 删除账号及其学习数据（仅超级管理员，不可删自己/最后一个管理员）
 *   GET    /api/data          → 当前用户的数据；无数据 204
 *   PUT    /api/data          → 保存当前用户的数据，可选 baseRevision 做乐观锁（冲突 409）
 *   POST   /api/data/import   → 用备份覆盖当前用户的数据（仅登录用户本人）
 */
import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { access, copyFile, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { validateData } from './validate.mjs'

const scryptAsync = promisify(scrypt)

const HOST = process.env.HOST ?? '127.0.0.1'
const PORT = Number(process.env.PORT ?? 3001)
const DATA_DIR = process.env.DATA_DIR ?? '/var/lib/word-adventure'
const USERS_FILE = join(DATA_DIR, 'users.json')
const SESSIONS_FILE = join(DATA_DIR, 'sessions.json')
const REGISTRATION_LIMITS_FILE = join(DATA_DIR, 'registration-limits.json')
const REGISTRATION_IP_KEY_FILE = join(DATA_DIR, 'registration-ip.key')
const USER_DATA_DIR = join(DATA_DIR, 'data')
/** 多用户改造前的单文件数据，首次启动时迁移给 lebao */
const LEGACY_DATA_FILE = join(DATA_DIR, 'data.json')

const MAX_BODY_BYTES = 2 * 1024 * 1024
/** 会话有效期 180 天，登录一次后日常无感 */
const SESSION_TTL_MS = 180 * 24 * 60 * 60 * 1000
const COOKIE_NAME = 'wa_session'
/** 只接受这个自定义请求头，配合 SameSite=Strict 阻断跨站写入 */
const CLIENT_HEADER = 'word-adventure'
/** 登录失败限速：同一 IP + 用户名组合在时间窗口内最多失败次数，超出即 429 */
const LOGIN_LIMIT = 5
/** 同一 IP 在时间窗口内尝试过的不同用户名上限，超过即视为遍历账号列表的扫描 */
const IP_SCAN_LIMIT = 20
const LOGIN_WINDOW_MS = 5 * 60 * 1000
/** 用户名不存在时用于等时占位的假盐与假哈希，保证「用户不存在」也付出同样的 scrypt 开销 */
const DUMMY_SALT = '00000000000000000000000000000000'
const DUMMY_HASH = '00'.repeat(64)
const MAX_SESSIONS = 200
/** 用户名：2-20 位字母、数字或下划线 */
const USERNAME_PATTERN = /^[A-Za-z0-9_]{2,20}$/
const PASSWORD_MIN = 6
const PASSWORD_MAX = 64
/** 公开注册专用：恰好 6 位 ASCII 字母数字，且两类字符都必须出现 */
const REGISTRATION_PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*[0-9])[A-Za-z0-9]{6}$/
const REGISTRATION_DAILY_LIMIT = 2
const REGISTRATION_BODY_BYTES = 4096
const REGISTRATION_FAILURE_LIMIT = 10
const REGISTRATION_FAILURE_WINDOW_MS = 10 * 60 * 1000
/** scrypt 消耗 CPU 和内存：全局只允许少量并发，避免登录扫描拖垮进程 */
const SCRYPT_MAX_CONCURRENCY = Math.max(
  1,
  Math.min(8, Number(process.env.SCRYPT_MAX_CONCURRENCY) || 4),
)
const SCRYPT_MAX_QUEUE = 64

/** 首次启动的默认账号，可用环境变量覆盖 */
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin'
const ADMIN_PASSWORD_ENV = process.env.ADMIN_PASSWORD || ''
const CHILD_USERNAME = process.env.CHILD_USERNAME || 'lebao'
const CHILD_PASSWORD_ENV = process.env.CHILD_PASSWORD || ''
const CHILD_PASSWORD = CHILD_PASSWORD_ENV || '1234lebao'

/**
 * 是否采信反向代理传来的 X-Forwarded-For。
 *
 * 默认只在「后端只监听回环地址」时开启：此时 3001 端口外部连不到，
 * 请求必定经过本机代理，这个头不可能被客户端伪造，登录限速仍能按真实 IP 计算。
 * 一旦后端监听非回环地址（可能被直接暴露），默认不采信，
 * 需要显式 TRUST_PROXY=1 开启，或用 TRUST_PROXY_IPS 限定可信代理 IP。
 */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1'])
const TRUST_PROXY =
  process.env.TRUST_PROXY === '1' ||
  (process.env.TRUST_PROXY !== '0' && LOOPBACK_HOSTS.has(HOST))
const TRUST_PROXY_IPS = new Set(
  (process.env.TRUST_PROXY_IPS ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
)

/**
 * 默认教材：人教版（主编：吴欣）四年级上册。
 * 与前端 src/data/textbooks.ts 的 DEFAULT_TEXTBOOK_ID 一致。
 * lebao 账号固定用这一册：它的词条 id 与内置词库一致，学习进度可以原样沿用。
 */

/** 用户记录：{ id, username, role, salt, passwordHash, createdAt } */
let users = []
/** token → { userId, expiresAt } */
const sessions = new Map()
const loginFailures = new Map()
const registrationFailures = new Map()
/** 只保存当天成功次数；键为服务端 HMAC 后的 IP，不落明文 IP */
let registrationLimits = { day: '', counts: {} }
let registrationIpSecret = ''
let registrationSaveChain = Promise.resolve()

let usersSaveChain = Promise.resolve()

let userMutationChain = Promise.resolve()

function withUserMutation(operation) {
  const task = userMutationChain.catch(() => {}).then(operation)
  // 锁链本身始终可继续：一次失败不能卡死后续账号操作
  userMutationChain = task.catch(() => {})
  return task
}
let writeChain = Promise.resolve()

/* ------------------------------ 基础工具 ------------------------------ */

/**
 * 取真实客户端 IP：仅在受信代理模式下采信 X-Forwarded-For。
 * 取链尾而不是链首：反向代理（Caddy）会把真实来源追加到末尾，
 * 客户端自带的伪造值只会出现在前面；信任链首等于让请求方自定义 IP 绕过限流。
 */
function clientIp(request) {
  const remote = request.socket.remoteAddress ?? 'unknown'
  if (TRUST_PROXY) {
    const forwarded = request.headers['x-forwarded-for']
    if (typeof forwarded === 'string' && forwarded.length > 0) {
      // 指定了代理白名单时，只采信来自白名单代理的请求
      if (TRUST_PROXY_IPS.size === 0 || TRUST_PROXY_IPS.has(remote)) {
        const chain = forwarded.split(',').map((item) => item.trim()).filter(Boolean)
        if (chain.length > 0) return chain[chain.length - 1]
      }
    }
  }
  return remote
}

function json(response, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    ...extraHeaders,
    'content-length': Buffer.byteLength(body),
  })
  response.end(body)
}

function httpError(status, message, code) {
  return Object.assign(new Error(message), { status, code })
}

/** 仅回归测试启用：该目录下出现与故障同名的文件时，注入一次写失败 */
const TEST_FAULT_DIR = process.env.WA_TEST_FAULT_DIR ?? ''

async function maybeInjectFault(name) {
  if (!TEST_FAULT_DIR) return
  try {
    await access(join(TEST_FAULT_DIR, name))
  } catch (error) {
    if (error?.code === 'ENOENT') return
    throw error
  }
  throw new Error(`[test] injected fault: ${name}`)
}

function sendHttpError(response, error, fallbackMessage) {
  const status = Number.isInteger(error?.status) ? error.status : 500
  if (status >= 500) console.error(`[api] ${fallbackMessage}`, error)
  const message = status >= 500 ? fallbackMessage : (error?.message ?? fallbackMessage)
  json(response, status, { error: message, ...(error?.code ? { code: error.code } : {}) })
}

function hasSameOrigin(request) {
  const origin = request.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === request.headers.host
  } catch {
    return false
  }
}

function sessionCookie(request, token) {
  const remote = request.socket.remoteAddress ?? ''
  const trustedProxy = TRUST_PROXY && (TRUST_PROXY_IPS.size === 0 || TRUST_PROXY_IPS.has(remote))
  const forwardedProto = trustedProxy ? request.headers['x-forwarded-proto'] : ''
  const secure = process.env.COOKIE_SECURE === '1' ||
    (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https')
  return `${COOKIE_NAME}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(
    SESSION_TTL_MS / 1000,
  )}${secure ? '; Secure' : ''}`
}

function readCookie(request, name) {
  const header = request.headers.cookie
  if (!header) return ''
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    if (part.slice(0, index).trim() === name) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim())
      } catch {
        // 畸形百分号编码按无效会话处理，不能让异常打断整个请求
        return ''
      }
    }
  }
  return ''
}

function readBody(request, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > maxBytes) {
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

function failureKey(ip, username) {
  return `${ip}:${String(username ?? '').trim().toLowerCase()}`
}

/**
 * 记录一次登录失败。
 * - 细粒度（IP + 用户名）：同一个账号被反复猜时用来触发硬锁。
 * - 粗粒度（IP）：只统计「换过用户名」的失败，用来识别遍历账号列表的扫描行为。
 *   同一用户名的连续失败不推高它，否则家长或孩子输错几次就会把整个出口 IP 锁死，
 *   连正确密码也进不去。
 */
function registerLoginFailure(ip, username) {
  const now = Date.now()
  // 顺带清理过期记录：否则被扫描的 IP 会让这张表无限增长
  if (loginFailures.size > 500) {
    for (const [key, item] of loginFailures) {
      if (now > item.resetAt) loginFailures.delete(key)
    }
  }
  const name = String(username ?? '').trim().toLowerCase()

  const fineKey = failureKey(ip, username)
  const fine = loginFailures.get(fineKey)
  if (!fine || now > fine.resetAt) {
    loginFailures.set(fineKey, { count: 1, resetAt: now + LOGIN_WINDOW_MS })
  } else {
    fine.count += 1
  }

  if (!name) return
  const coarse = loginFailures.get(ip)
  if (!coarse || now > coarse.resetAt) {
    loginFailures.set(ip, { names: new Set([name]), resetAt: now + LOGIN_WINDOW_MS })
  } else {
    coarse.names.add(name)
  }
}

/** 细粒度锁：该 IP + 该用户名已被反复猜，直接拒绝，不再消耗 scrypt */
function isAccountRateLimited(ip, username) {
  const now = Date.now()
  const fine = loginFailures.get(failureKey(ip, username))
  return Boolean(fine && fine.count > LOGIN_LIMIT && now <= fine.resetAt)
}

/** 粗粒度扫描判定：该 IP 试过的不同用户名是否已超上限（只用于把错误响应统一成 429，不阻断正确凭据） */
function isIpScanLimited(ip) {
  const now = Date.now()
  const coarse = loginFailures.get(ip)
  return Boolean(coarse && coarse.names.size > IP_SCAN_LIMIT && now <= coarse.resetAt)
}

/** 登录成功：清掉该用户名的细粒度计数与该 IP 的扫描计数，避免限速误伤后续正常登录 */
function clearLoginFailures(ip, username) {
  loginFailures.delete(failureKey(ip, username))
  loginFailures.delete(ip)
}

/* ------------------------------ 密码处理 ------------------------------ */

let scryptActive = 0
const scryptWaiters = []

function acquireScrypt() {
  if (scryptActive < SCRYPT_MAX_CONCURRENCY) {
    scryptActive += 1
    return Promise.resolve(releaseScrypt)
  }
  if (scryptWaiters.length >= SCRYPT_MAX_QUEUE) {
    return Promise.reject(httpError(429, 'too many attempts', 'server-busy'))
  }
  return new Promise((resolve, reject) => {
    scryptWaiters.push({ resolve, reject })
  })
}

function releaseScrypt() {
  const next = scryptWaiters.shift()
  if (next) {
    // 把当前执行槽直接交给下一个等待者，active 计数不变
    next.resolve(releaseScrypt)
    return
  }
  scryptActive = Math.max(0, scryptActive - 1)
}

async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const release = await acquireScrypt()
  try {
    const derived = await scryptAsync(password, salt, 64)
    return { salt, passwordHash: derived.toString('hex') }
  } finally {
    release()
  }
}

async function verifyPassword(password, salt, passwordHash) {
  const release = await acquireScrypt()
  try {
    // 盐/哈希缺失（用户名不存在）时用固定占位值，仍完整跑一次 scrypt，
    // 使「用户名不存在」与「密码错误」的响应时间无法区分
    const derived = await scryptAsync(password, salt ?? DUMMY_SALT, 64)
    const expected = Buffer.from(passwordHash ?? DUMMY_HASH, 'hex')
    if (expected.length !== derived.length) return false
    return timingSafeEqual(derived, expected)
  } catch {
    return false
  } finally {
    release()
  }
}

function findUserByName(username) {
  const key = String(username ?? '').trim().toLowerCase()
  if (!key) return null
  return users.find((user) => user.username.toLowerCase() === key) ?? null
}

function findUserById(id) {
  return users.find((user) => user.id === id) ?? null
}

/** 凭据代次：旧数据没有该字段时按 1 处理；改密后递增，旧会话即使落盘也不能复活 */
function credentialVersionOf(user) {
  const version = Number(user?.credentialVersion)
  return Number.isFinite(version) ? Math.max(1, Math.floor(version)) : 1
}

function publicUser(user) {
  return {
    username: user.username,
    role: user.role,
    createdAt: user.createdAt,
    lastLoginAt: typeof user.lastLoginAt === 'string' ? user.lastLoginAt : '',
  }
}

/**
 * 写入前按账号纠正教材设置。
 * lebao 账号固定使用默认教材：它的学习进度按内置词库的词条 id 记录，
 * 换成别的教材会让进度对不上，因此服务端强制纠正，避免误操作清空孩子的进度。
 */
function enforceTextbook(username, data) {
  if (username !== CHILD_USERNAME) return data
  const settings = data?.settings
  if (!settings || typeof settings !== 'object') return data
  if (settings.textbookId === undefined) return data
  const next = { ...settings }
  delete next.textbookId
  // 起始单元夹回 1-6：默认教材只有 6 个单元
  const startUnit = Number(next.startUnit)
  if (Number.isFinite(startUnit)) {
    next.startUnit = Math.min(6, Math.max(1, Math.round(startUnit)))
  }
  return { ...data, settings: next }
}

/* ------------------------------ 用户存储 ------------------------------ */

async function loadUsers() {
  try {
    const raw = await readFile(USERS_FILE, 'utf8')
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed?.users)) throw new Error('users.json 结构不正确')
    users = parsed.users.filter(
      (user) =>
        user &&
        typeof user.id === 'string' &&
        typeof user.username === 'string' &&
        (user.role === 'admin' || user.role === 'user') &&
        typeof user.salt === 'string' &&
        typeof user.passwordHash === 'string' &&
        typeof user.createdAt === 'string',
    )
    if (users.length === 0) throw new Error('users.json 中没有有效用户')
    console.log(`[api] 已加载 ${users.length} 个用户`)
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
    await createDefaultUsers()
  }
}

function persistUsers() {
  const payload = JSON.stringify({ version: 1, users })
  const task = usersSaveChain
    .catch(() => {})
    .then(async () => {
      await maybeInjectFault('users_write')
      await mkdir(DATA_DIR, { recursive: true })
      const tmp = `${USERS_FILE}.${process.pid}.tmp`
      await writeFile(tmp, payload, 'utf8')
      await rename(tmp, USERS_FILE)
    })
  // 链尾单独兜底，避免未处理 rejection 中断进程；原始 task 仍返回给调用方判断成败
  usersSaveChain = task.catch((error) => console.error('[api] 保存用户失败', error))
  return task
}

function registrationDay(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

function ensureRegistrationDay() {
  const today = registrationDay()
  if (registrationLimits.day !== today) registrationLimits = { day: today, counts: {} }
  return today
}

function registrationIpHash(ip) {
  return createHmac('sha256', registrationIpSecret).update(ip).digest('hex')
}

function registrationSuccessCount(ip) {
  ensureRegistrationDay()
  return Number(registrationLimits.counts[registrationIpHash(ip)]) || 0
}

function isRegistrationFailureLimited(ip) {
  const record = registrationFailures.get(ip)
  return Boolean(record && record.count >= REGISTRATION_FAILURE_LIMIT && record.resetAt > Date.now())
}

function noteRegistrationFailure(ip) {
  const now = Date.now()
  if (registrationFailures.size > 500) {
    for (const [key, record] of registrationFailures) {
      if (record.resetAt <= now) registrationFailures.delete(key)
    }
  }
  const current = registrationFailures.get(ip)
  if (!current || current.resetAt <= now) {
    registrationFailures.set(ip, { count: 1, resetAt: now + REGISTRATION_FAILURE_WINDOW_MS })
  } else {
    current.count += 1
  }
}

function persistRegistrationLimits() {
  const payload = JSON.stringify({ version: 1, ...registrationLimits })
  const task = registrationSaveChain
    .catch(() => {})
    .then(async () => {
      await maybeInjectFault('registration_limits_write')
      await mkdir(DATA_DIR, { recursive: true })
      const tmp = `${REGISTRATION_LIMITS_FILE}.${process.pid}.tmp`
      await writeFile(tmp, payload, { encoding: 'utf8', mode: 0o600 })
      await rename(tmp, REGISTRATION_LIMITS_FILE)
    })
  registrationSaveChain = task.catch((error) => console.error('[api] 保存注册限额失败', error))
  return task
}

async function loadRegistrationLimits() {
  const configuredSecret = (process.env.REGISTRATION_IP_SECRET ?? '').trim()
  if (configuredSecret) {
    if (configuredSecret.length < 32) throw new Error('REGISTRATION_IP_SECRET 至少需要 32 个字符')
    registrationIpSecret = configuredSecret
  } else {
    try {
      registrationIpSecret = (await readFile(REGISTRATION_IP_KEY_FILE, 'utf8')).trim()
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      const generated = randomBytes(32).toString('hex')
      try {
        await writeFile(REGISTRATION_IP_KEY_FILE, generated, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
        registrationIpSecret = generated
      } catch (writeError) {
        if (writeError?.code !== 'EEXIST') throw writeError
        registrationIpSecret = (await readFile(REGISTRATION_IP_KEY_FILE, 'utf8')).trim()
      }
    }
  }
  if (registrationIpSecret.length < 32) throw new Error('注册 IP 密钥无效')

  const today = registrationDay()
  registrationLimits = { day: today, counts: {} }
  try {
    const parsed = JSON.parse(await readFile(REGISTRATION_LIMITS_FILE, 'utf8'))
    if (parsed?.day !== today || !parsed.counts || typeof parsed.counts !== 'object') return
    for (const [key, value] of Object.entries(parsed.counts)) {
      const count = Number(value)
      if (/^[a-f0-9]{64}$/.test(key) && Number.isInteger(count) && count > 0) {
        registrationLimits.counts[key] = count
      }
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
}

async function createDefaultUsers() {
  const now = new Date().toISOString()
  const adminPassword = ADMIN_PASSWORD_ENV || randomBytes(12).toString('base64url')
  const admin = {
    id: randomBytes(8).toString('hex'),
    username: ADMIN_USERNAME,
    role: 'admin',
    createdAt: now,
    ...(await hashPassword(adminPassword)),
  }
  const child = {
    id: randomBytes(8).toString('hex'),
    username: CHILD_USERNAME,
    role: 'user',
    createdAt: now,
    ...(await hashPassword(CHILD_PASSWORD)),
  }
  users = [admin, child]
  await persistUsers()
  console.log(`[api] 已初始化账号：${admin.username}（超级管理员）、${child.username}`)
  if (!ADMIN_PASSWORD_ENV) {
    console.log(`[api] 未配置 ADMIN_PASSWORD，超级管理员 ${admin.username} 的随机密码为：${adminPassword}`)
  }
  await migrateLegacyData(child.id)
}

/** 把旧的单用户 data.json 复制成指定用户的数据文件；原文件保留不动 */
async function migrateLegacyData(userId) {
  const target = dataFileFor(userId)
  try {
    await access(target)
    return
  } catch {
    // 目标文件不存在，继续迁移
  }
  try {
    const raw = await readFile(LEGACY_DATA_FILE, 'utf8')
    JSON.parse(raw)
    await mkdir(USER_DATA_DIR, { recursive: true })
    await writeFile(target, raw, 'utf8')
    await copyFile(LEGACY_DATA_FILE, `${LEGACY_DATA_FILE}.pre-multiuser.bak`)
    console.log(`[api] 已把旧数据迁移给用户 ${userId}，原文件保留为 data.json`)
  } catch (error) {
    if (error?.code !== 'ENOENT') console.error('[api] 迁移旧数据失败', error)
  }
}

/** 迁移确认后把旧的单文件 data.json 归档为 data.json.archived；.pre-multiuser.bak 保留作人工回滚 */
async function archiveLegacyData() {
  try {
    await access(LEGACY_DATA_FILE)
  } catch {
    // 原文件不存在（首次全新部署或已归档过），无需处理
    return
  }
  try {
    // 仅在迁移目标确实存在时才归档，避免迁移失败时把唯一数据源也挪走
    const child = findUserByName(CHILD_USERNAME)
    if (child) await access(dataFileFor(child.id))
    await rename(LEGACY_DATA_FILE, `${LEGACY_DATA_FILE}.archived`)
    console.log('[api] 已归档旧数据文件 data.json → data.json.archived')
  } catch (error) {
    if (error?.code !== 'ENOENT') console.error('[api] 归档旧数据失败', error)
  }
}

/* ------------------------------ 会话存储 ------------------------------ */

function dataFileFor(userId) {
  return join(USER_DATA_DIR, `${userId}.json`)
}

/** 统计某用户已通关关卡数：读取其 data 文件中带 clearedAt 的 levelClears 条目，失败按 0 处理 */
async function countClearedLevels(userId) {
  try {
    const raw = await readFile(dataFileFor(userId), 'utf8')
    const data = JSON.parse(raw)
    const clears = data?.levelClears
    if (!clears || typeof clears !== 'object') return 0
    return Object.values(clears).filter(
      (item) => item && typeof item.clearedAt === 'string' && item.clearedAt.length > 0,
    ).length
  } catch {
    return 0
  }
}

function currentSession(request) {
  const token = readCookie(request, COOKIE_NAME)
  if (!token) return null
  const record = sessions.get(token)
  if (!record) return null
  if (record.expiresAt <= Date.now()) {
    sessions.delete(token)
    persistSessions()
    return null
  }
  const user = findUserById(record.userId)
  if (!user) {
    sessions.delete(token)
    persistSessions()
    return null
  }
  // 改密后用户的凭据代次会递增；旧 Cookie 即使还在磁盘里也必须作废
  if (credentialVersionOf(record) !== credentialVersionOf(user)) {
    sessions.delete(token)
    persistSessions()
    return null
  }
  return { token, user }
}

function sessionUserStillActive(session) {
  return Boolean(session?.user?.id && findUserById(session.user.id))
}

function pruneSessions() {
  const now = Date.now()
  for (const [token, record] of sessions) {
    if (!record || record.expiresAt <= now) sessions.delete(token)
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
  const task = sessionSaveChain
    .catch(() => {})
    .then(async () => {
      await maybeInjectFault('sessions_write')
      await mkdir(DATA_DIR, { recursive: true })
      const tmp = `${SESSIONS_FILE}.${process.pid}.tmp`
      await writeFile(tmp, payload, 'utf8')
      await rename(tmp, SESSIONS_FILE)
    })
  sessionSaveChain = task.catch((error) => console.error('[api] 保存会话失败', error))
  return task
}

async function loadSessions() {
  try {
    const raw = await readFile(SESSIONS_FILE, 'utf8')
    const parsed = JSON.parse(raw)
    const now = Date.now()
    for (const [token, record] of Object.entries(parsed?.tokens ?? {})) {
      // 旧版本的 value 是数字（未绑定用户），这类会话直接作废，用户重新登录即可
      if (!record || typeof record !== 'object') continue
      if (typeof token !== 'string' || token.length < 32) continue
      if (typeof record.userId !== 'string' || !findUserById(record.userId)) continue
      if (!Number.isFinite(record.expiresAt) || record.expiresAt <= now) continue
      sessions.set(token, {
        userId: record.userId,
        expiresAt: Number(record.expiresAt),
        credentialVersion: credentialVersionOf(record),
      })
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') console.error('[api] 读取会话失败', error)
  }
}

/* ------------------------------ 学习数据读写 ------------------------------ */

async function readState(userId) {
  const file = dataFileFor(userId)
  let raw
  try {
    raw = await readFile(file, 'utf8')
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || !parsed.data) {
      throw new Error('学习数据文件结构不正确')
    }
    return { data: parsed.data, revision: Number(parsed.revision) || 0 }
  } catch (error) {
    // 损坏文件不能被当成「没有数据」静默覆盖；先保留一份证据，再让接口返回 500
    try {
      await copyFile(file, `${file}.corrupt`)
    } catch (copyError) {
      if (copyError?.code !== 'ENOENT') console.error('[api] 保留损坏数据副本失败', copyError)
    }
    throw error
  }
}

async function saveState(userId, state) {
  await mkdir(USER_DATA_DIR, { recursive: true })
  const file = dataFileFor(userId)
  // 覆盖前保留上一版；但主文件已损坏时不能拿它顶掉最后一份好备份
  try {
    const raw = await readFile(file, 'utf8')
    let valid = false
    try {
      const previous = JSON.parse(raw)
      valid = Boolean(previous && typeof previous === 'object' && previous.data)
    } catch {
      valid = false
    }
    if (valid) {
      await copyFile(file, `${file}.bak`)
    } else {
      // 保留损坏证据，并跳过 .bak 覆盖，避免唯一的好备份被污染
      await copyFile(file, `${file}.corrupt`)
      console.error(`[api] 主数据文件结构异常，已保留证据并跳过备份覆盖：${file}`)
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
  await maybeInjectFault('state_write')
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(state), 'utf8')
  await rename(tmp, file)
}

/* ------------------------------ 路由 ------------------------------ */

async function handleRequest(request, response) {
  // 固定 base：不信任 Host，也避免畸形 Host 让 URL 解析抛出未捕获异常
  const url = new URL(request.url ?? '/', 'http://127.0.0.1')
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

  if (path === '/api/register') {
    if (request.method !== 'POST') {
      request.resume()
      json(response, 405, { error: 'Method Not Allowed' }, { allow: 'POST' })
      return
    }
    const ip = clientIp(request)
    if (!String(request.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
      request.resume()
      json(response, 415, { error: '请使用 JSON 提交', code: 'invalid-content-type' })
      return
    }
    if (request.headers['x-requested-with'] !== 'word-adventure' || !hasSameOrigin(request)) {
      request.resume()
      noteRegistrationFailure(ip)
      json(response, 403, { error: '注册请求无效', code: 'request-rejected' })
      return
    }
    if (isRegistrationFailureLimited(ip)) {
      json(response, 429, { error: '尝试次数过多，请稍后再试', code: 'too-many-attempts' })
      return
    }

    try {
      const rawBody = await readBody(request, REGISTRATION_BODY_BYTES)
      let payload
      try {
        payload = JSON.parse(rawBody)
      } catch {
        throw httpError(400, '请求格式不正确', 'invalid-body')
      }
      const username = typeof payload?.username === 'string' ? payload.username.trim() : ''
      const password = typeof payload?.password === 'string' ? payload.password : ''
      if (!USERNAME_PATTERN.test(username)) {
        noteRegistrationFailure(ip)
        throw httpError(400, '用户名需为 2-20 位字母、数字或下划线', 'invalid-username')
      }
      if (!REGISTRATION_PASSWORD_PATTERN.test(password)) {
        noteRegistrationFailure(ip)
        throw httpError(400, '密码需为 6 位，且同时包含字母和数字', 'invalid-password')
      }

      const created = await withUserMutation(async () => {
        const ipKey = registrationIpHash(ip)
        const previousCount = registrationSuccessCount(ip)
        if (previousCount >= REGISTRATION_DAILY_LIMIT) {
          throw httpError(429, '因安全策略限制，当前网络今天注册用户较多，请明天再试', 'daily-limit')
        }

        const existing = findUserByName(username)
        // 即使重名也执行一次真实哈希，降低通过响应时间枚举账号的可能性
        const credentials = await hashPassword(password)
        if (existing) {
          throw httpError(409, '注册失败，请更换用户名或稍后重试', 'registration-failed')
        }

        const now = new Date().toISOString()
        const candidate = {
          id: randomBytes(8).toString('hex'),
          username,
          role: 'user',
          ...credentials,
          credentialVersion: 1,
          createdAt: now,
          lastLoginAt: now,
        }
        registrationLimits.counts[ipKey] = previousCount + 1
        try {
          await persistRegistrationLimits()
        } catch (error) {
          registrationLimits.counts[ipKey] = previousCount
          throw error
        }

        users.push(candidate)
        try {
          await persistUsers()
        } catch (error) {
          users = users.filter((item) => item.id !== candidate.id)
          registrationLimits.counts[ipKey] = previousCount
          try {
            await persistRegistrationLimits()
          } catch (rollbackError) {
            console.error('[api] 回滚注册限额失败', rollbackError)
          }
          throw error
        }
        return candidate
      })

      registrationFailures.delete(ip)
      const token = randomBytes(32).toString('hex')
      const userId = created.id
      sessions.set(token, {
        userId,
        credentialVersion: credentialVersionOf(created),
        expiresAt: Date.now() + SESSION_TTL_MS,
      })
      pruneSessions()
      persistSessions()
      console.log(`[api] 注册成功 username=${created.username} ip=${ip}`)
      json(response, 201, { ok: true, user: publicUser(created) }, {
        'set-cookie': sessionCookie(request, token),
      })
    } catch (error) {
      if ([400, 409].includes(error?.status)) noteRegistrationFailure(ip)
      sendHttpError(response, error)
    }
    return
  }

  if (path === '/api/login') {
    if (request.method !== 'POST') {
      json(response, 405, { error: 'method not allowed' })
      return
    }
    let username = ''
    let password = ''
    try {
      const payload = JSON.parse(await readBody(request))
      username = typeof payload?.username === 'string' ? payload.username.trim() : ''
      password = typeof payload?.password === 'string' ? payload.password : ''
    } catch {
      json(response, 400, { error: 'invalid json' })
      return
    }
    // 细粒度锁：该 IP + 该用户名已被反复猜，直接拒绝（不再消耗 scrypt）
    if (isAccountRateLimited(ip, username)) {
      json(response, 429, { error: 'too many attempts', code: 'too-many-attempts' })
      return
    }
    const user = findUserByName(username)
    // scrypt 排队期间管理员可能原地修改同一个 user 对象，这里先快照凭据代次
    const expectedCredentialVersion = credentialVersionOf(user)
    // 用户不存在时同样走一次 scrypt（占位），消除用响应时间枚举用户名的可能
    let ok = false
    try {
      ok = await verifyPassword(password, user?.salt, user?.passwordHash)
    } catch (error) {
      if (error?.status === 429) {
        json(response, 429, { error: 'too many attempts', code: 'server-busy' })
        return
      }
      throw error
    }
    if (!user || !ok) {
      registerLoginFailure(ip, username)
      console.warn(`[api] 登录失败 username=${username || '(空)'} ip=${ip}`)
      // 该 IP 试过太多不同用户名时统一回 429，攻击者无法再用状态码区分用户名是否存在。
      // 这里刻意不阻断正确凭据：限速一旦误伤正确密码，家长和孩子就进不去了。
      const limited = isIpScanLimited(ip)
      json(response, limited ? 429 : 401, { error: limited ? 'too many attempts' : 'unauthorized', code: limited ? 'too-many-attempts' : 'invalid-credentials' })
      return
    }
    // scrypt 排队期间密码可能已被管理员重置：验证通过后必须重新按当前凭据代次签发，
    // 否则旧密码请求会在改密完成后建立一个新的有效会话。
    const currentUser = findUserById(user.id)
    const credentialVersion = credentialVersionOf(currentUser)
    if (!currentUser || credentialVersion !== expectedCredentialVersion) {
      registerLoginFailure(ip, username)
      json(response, 401, { error: 'unauthorized', code: 'invalid-credentials' })
      return
    }
    const token = randomBytes(32).toString('hex')
    sessions.set(token, {
      userId: currentUser.id,
      expiresAt: Date.now() + SESSION_TTL_MS,
      credentialVersion,
    })
    pruneSessions()
    persistSessions()
    clearLoginFailures(ip, username)
    // 记录上次登录时间：仅写服务端账号表 users.json，不进入客户端同步数据，写入失败不阻断登录
    try {
      await withUserMutation(async () => {
        const target = findUserById(currentUser.id)
        if (target) target.lastLoginAt = new Date().toISOString()
      })
    } catch (error) {
      console.error('[api] 写入上次登录时间失败', error)
    }
    console.log(`[api] 登录成功 username=${user.username} ip=${ip}`)
    json(
      response,
      200,
      { ok: true, user: publicUser(findUserById(currentUser.id) ?? currentUser) },
      {
        'set-cookie': sessionCookie(request, token),
      },
    )
    return
  }

  if (path === '/api/session') {
    if (request.method === 'GET') {
      const session = currentSession(request)
      if (!session) {
        json(response, 200, { authorized: false })
        return
      }
      json(response, 200, { authorized: true, user: publicUser(session.user) })
      return
    }

    if (request.method === 'DELETE') {
      const session = currentSession(request)
      if (session) {
        sessions.delete(session.token)
        persistSessions()
      }
      json(
        response,
        200,
        { ok: true },
        { 'set-cookie': `${COOKIE_NAME}=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0` },
      )
      return
    }

    json(response, 405, { error: 'method not allowed' })
    return
  }

  if (path === '/api/users') {
    const session = currentSession(request)
    if (!session) {
      json(response, 401, { error: 'unauthorized' })
      return
    }
    if (session.user.role !== 'admin') {
      json(response, 403, { error: 'forbidden' })
      return
    }

    if (request.method === 'GET') {
      const list = await Promise.all(
        [...users]
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .map(async (user) => ({
            ...publicUser(user),
            clearedLevels: await countClearedLevels(user.id),
          })),
      )
      json(response, 200, { users: list })
      return
    }

    if (request.method === 'POST') {
      let username = ''
      let password = ''
      try {
        const payload = JSON.parse(await readBody(request))
        username = typeof payload?.username === 'string' ? payload.username.trim() : ''
        password = typeof payload?.password === 'string' ? payload.password : ''
      } catch {
        json(response, 400, { error: 'invalid json' })
        return
      }
      if (!USERNAME_PATTERN.test(username)) {
        json(response, 400, { error: 'invalid username', code: 'invalid-username' })
        return
      }
      if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
        json(response, 400, { error: 'invalid password', code: 'invalid-password' })
        return
      }
      if (findUserByName(username)) {
        json(response, 409, { error: 'username exists', code: 'username-exists' })
        return
      }
      try {
        const created = await withUserMutation(async () => {
          // 进入账号锁后重新查重；哈希期间不会有另一个创建请求插队
          if (findUserByName(username)) throw httpError(409, 'username exists', 'username-exists')
          const candidate = {
            id: randomBytes(8).toString('hex'),
            username,
            role: 'user',
            createdAt: new Date().toISOString(),
            ...(await hashPassword(password)),
          }
          if (findUserByName(username)) throw httpError(409, 'username exists', 'username-exists')
          users.push(candidate)
          try {
            await persistUsers()
          } catch (error) {
            users = users.filter((item) => item.id !== candidate.id)
            throw error
          }
          return candidate
        })
        console.log(`[api] 管理员 ${session.user.username} 创建用户 ${username}`)
        json(response, 201, { ok: true, user: publicUser(created) })
      } catch (error) {
        sendHttpError(response, error, 'create user failed')
      }
      return
    }

    json(response, 405, { error: 'method not allowed' })
    return
  }

  // /api/users/:username 及子路径：重置密码、删除用户（仅超级管理员）
  if (path.startsWith('/api/users/')) {
    const session = currentSession(request)
    if (!session) {
      json(response, 401, { error: 'unauthorized' })
      return
    }
    if (session.user.role !== 'admin') {
      json(response, 403, { error: 'forbidden' })
      return
    }
    const segments = path.slice('/api/users/'.length).split('/').filter(Boolean)
    let targetName = ''
    try {
      targetName = decodeURIComponent(segments[0] ?? '')
    } catch {
      targetName = segments[0] ?? ''
    }
    const target = findUserByName(targetName)
    if (!target) {
      json(response, 404, { error: 'user not found', code: 'user-not-found' })
      return
    }

    // 重置密码：POST /api/users/:username/password
    if (segments.length === 2 && segments[1] === 'password' && request.method === 'POST') {
      let newPassword = ''
      try {
        const payload = JSON.parse(await readBody(request))
        newPassword = typeof payload?.password === 'string' ? payload.password : ''
      } catch {
        json(response, 400, { error: 'invalid json' })
        return
      }
      if (newPassword.length < PASSWORD_MIN || newPassword.length > PASSWORD_MAX) {
        json(response, 400, { error: 'invalid password', code: 'invalid-password' })
        return
      }
      try {
        await withUserMutation(async () => {
          const current = findUserByName(targetName)
          if (!current) throw httpError(404, 'user not found', 'user-not-found')
          const previousSalt = current.salt
          const previousHash = current.passwordHash
          const previousCredentialVersion = credentialVersionOf(current)
          const hashed = await hashPassword(newPassword)
          current.salt = hashed.salt
          current.passwordHash = hashed.passwordHash
          current.credentialVersion = previousCredentialVersion + 1
          try {
            await persistUsers()
          } catch (error) {
            current.salt = previousSalt
            current.passwordHash = previousHash
            current.credentialVersion = previousCredentialVersion
            throw error
          }
          // 改密码即视为凭据轮换：作废该账号的全部旧会话，
          // 否则旧 Cookie 在 180 天有效期内仍能继续读写学习数据
          let revoked = 0
          for (const [token, record] of sessions) {
            if (record.userId === current.id) {
              sessions.delete(token)
              revoked += 1
            }
          }
          if (revoked > 0) await persistSessions()
          console.log(
            `[api] 管理员 ${session.user.username} 重置了 ${current.username} 的密码，作废 ${revoked} 个旧会话`,
          )
        })
        json(response, 200, { ok: true })
      } catch (error) {
        sendHttpError(response, error, 'reset password failed')
      }
      return
    }

    // 删除用户：DELETE /api/users/:username
    if (segments.length === 1 && request.method === 'DELETE') {
      if (target.id === session.user.id) {
        json(response, 400, { error: 'cannot delete yourself', code: 'cannot-delete-yourself' })
        return
      }
      const adminCount = users.filter((user) => user.role === 'admin').length
      if (target.role === 'admin' && adminCount <= 1) {
        json(response, 400, { error: 'cannot delete last admin', code: 'cannot-delete-last-admin' })
        return
      }
      try {
        await withUserMutation(async () => {
          const current = findUserByName(targetName)
          if (!current) throw httpError(404, 'user not found', 'user-not-found')
          if (current.id === session.user.id) {
            throw httpError(400, 'cannot delete yourself', 'cannot-delete-yourself')
          }
          const adminCount = users.filter((user) => user.role === 'admin').length
          if (current.role === 'admin' && adminCount <= 1) {
            throw httpError(400, 'cannot delete last admin', 'cannot-delete-last-admin')
          }
          const previousUsers = users
          users = users.filter((user) => user.id !== current.id)
          try {
            await persistUsers()
          } catch (error) {
            users = previousUsers
            throw error
          }
          // 账号删除已落盘，再吊销会话；会话写盘失败会返回 500，提示管理员结果不完整
          let revoked = 0
          for (const [token, record] of sessions) {
            if (record.userId === current.id) {
              sessions.delete(token)
              revoked += 1
            }
          }
          if (revoked > 0) await persistSessions()
          // 删除该用户的学习数据文件（含上一版备份），避免磁盘残留
          const file = dataFileFor(current.id)
          for (const fileToUnlink of [file, `${file}.bak`, `${file}.corrupt`]) {
            try {
              await unlink(fileToUnlink)
            } catch (error) {
              if (error?.code !== 'ENOENT') console.error('[api] 删除用户数据文件失败', error)
            }
          }
          console.log(`[api] 管理员 ${session.user.username} 删除了用户 ${current.username}`)
        })
        json(response, 200, { ok: true })
      } catch (error) {
        sendHttpError(response, error, 'delete user failed')
      }
      return
    }

    json(response, 405, { error: 'method not allowed' })
    return
  }

  // 导入备份：用一份合法数据覆盖当前用户本人的数据
  if (path === '/api/data/import') {
    const session = currentSession(request)
    if (!session) {
      json(response, 401, { error: 'unauthorized' })
      return
    }
    if (request.method !== 'POST') {
      json(response, 405, { error: 'method not allowed' })
      return
    }
    // 与 PUT 一致：自定义请求头 + SameSite=Strict 阻断跨站写入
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
    let data = payload?.data
    if (!validateData(data)) {
      json(response, 400, { error: 'invalid data', code: 'invalid-data' })
      return
    }
    // 请求体读取期间账号可能已被删除，不能让一个已删除账号的旧请求重新建数据
    if (!sessionUserStillActive(session)) {
      json(response, 401, { error: 'unauthorized' })
      return
    }
    // 与 PUT 相同：导入也不能绕过 lebao 的默认教材固定
    data = enforceTextbook(session.user.username, data)
    const userId = session.user.id
    try {
      let revision = 0
      const task = (writeChain = writeChain
        .catch(() => {})
        .then(async () => {
          const current = await readState(userId)
          revision = (current?.revision ?? 0) + 1
          await saveState(userId, { revision, savedAt: new Date().toISOString(), data })
        }))
      await task
      console.log(`[api] 导入备份 user=${session.user.username} revision=${revision}`)
      json(response, 200, { ok: true, revision })
    } catch (error) {
      console.error('[api] 导入备份失败', error)
      json(response, 500, { error: 'import failed' })
    }
    return
  }

  if (path !== '/api/data') {
    json(response, 404, { error: 'not found' })
    return
  }

  // 读写学习数据都必须持有有效会话 Cookie
  const session = currentSession(request)
  if (!session) {
    json(response, 401, { error: 'unauthorized' })
    return
  }
  const userId = session.user.id

  if (request.method === 'GET') {
    try {
      const state = await readState(userId)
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

    let data = payload?.data
    if (!validateData(data)) {
      json(response, 400, { error: 'invalid data', code: 'invalid-data' })
      return
    }
    // 请求体读取期间账号可能已被删除；即使乐观锁允许写入，也必须先拒绝已失效会话
    if (!sessionUserStillActive(session)) {
      json(response, 401, { error: 'unauthorized' })
      return
    }
    // lebao 账号的教材固定为默认册，防止误切换清空已有学习进度
    data = enforceTextbook(session.user.username, data)
    // 乐观锁：客户端带 baseRevision 时，若与服务端当前版本不一致则拒绝覆盖，
    // 避免多设备/离线→联网时旧数据冲掉新数据；不带时保持向后兼容直接写入
    const baseRevision =
      payload && Number.isFinite(payload.baseRevision) ? Number(payload.baseRevision) : null

    let outcome
    try {
      const task = (writeChain = writeChain
        .catch(() => {})
        .then(async () => {
          const current = await readState(userId)
          const currentRevision = current?.revision ?? 0
          if (baseRevision !== null && currentRevision !== baseRevision) {
            return { conflict: true, revision: currentRevision, data: current?.data ?? null }
          }
          const revision = currentRevision + 1
          await saveState(userId, { revision, savedAt: new Date().toISOString(), data })
          return { conflict: false, revision }
        }))
      outcome = await task
    } catch (error) {
      console.error('[api] 保存数据失败', error)
      json(response, 500, { error: 'save failed' })
      return
    }

    if (outcome.conflict) {
      json(response, 409, {
        error: 'revision conflict',
        revision: outcome.revision,
        data: outcome.data,
      })
      return
    }
    console.log(`[api] 保存数据 user=${session.user.username} revision=${outcome.revision}`)
    json(response, 200, { ok: true, revision: outcome.revision })
    return
  }

  json(response, 405, { error: 'method not allowed' })
}

const server = createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    console.error('[api] 未处理的请求异常', error)
    if (response.headersSent || response.destroyed) {
      response.destroy()
      return
    }
    try {
      json(response, 500, { error: 'internal server error' })
    } catch {
      response.destroy()
    }
  })
})

/* ------------------------------ 启动 ------------------------------ */

// 部署安全提示：把明显不安全的默认配置喊出来，别等出事才发现
if (!LOOPBACK_HOSTS.has(HOST)) {
  console.warn(
    '[api] 警告：后端监听在非回环地址，X-Forwarded-For 默认不采信，登录限速会按代理 IP 计算',
  )
}
if (!CHILD_PASSWORD_ENV) {
  console.warn(
    `[api] 警告：孩子账号 ${CHILD_USERNAME} 仍在使用默认口令，生产环境请设置 CHILD_PASSWORD`,
  )
}

await mkdir(USER_DATA_DIR, { recursive: true })
await loadUsers()
await loadRegistrationLimits()
// 兼容升级场景：users.json 已存在但 lebao 的数据还没迁移
const childUser = findUserByName(CHILD_USERNAME)
if (childUser) await migrateLegacyData(childUser.id)
await loadSessions()
// 清理无效/过期会话并重写文件，防止 sessions.json 随时间无限膨胀
pruneSessions()
persistSessions()
// 迁移确认后归档旧的单文件数据，释放根目录 clutter（.pre-multiuser.bak 仍保留）
await archiveLegacyData()

server.listen(PORT, HOST, () => {
  console.log(`[api] fox words listening on http://${HOST}:${PORT}, data dir: ${DATA_DIR}`)
})

let shuttingDown = false
async function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`[api] 收到 ${signal}，正在关闭`)
  const forceTimer = setTimeout(() => process.exit(1), 10000)
  forceTimer.unref()

  let serverClosed = false
  let writesSettled = false
  const finishIfReady = () => {
    if (serverClosed && writesSettled) process.exit(0)
  }
  server.close(() => {
    serverClosed = true
    finishIfReady()
  })
  server.closeIdleConnections?.()

  // 等用户、会话、注册限额和学习数据写盘链结束，避免 systemd 重启时丢最后一次写入
  await Promise.allSettled([usersSaveChain, sessionSaveChain, registrationSaveChain, writeChain])
  writesSettled = true
  server.closeIdleConnections?.()
  finishIfReady()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
