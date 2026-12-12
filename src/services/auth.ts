import type { Role, SessionUser } from '../types'
import { forgetLastUser, rememberLastUser } from './storage'

const SESSION_ENDPOINT = '/api/session'
const LOGIN_ENDPOINT = '/api/login'

export type SessionResult =
  | { status: 'online'; user: SessionUser }
  | { status: 'anonymous' }
  | { status: 'offline' }

export type LoginResult =
  | { ok: true; user: SessionUser }
  | { ok: false; reason: 'invalid' | 'rate-limited' | 'offline' }

export type RegisterResult =
  | { ok: true; user: SessionUser }
  | {
      ok: false
      reason: 'daily-limit' | 'rate-limited' | 'rejected' | 'invalid-username' | 'invalid-password' | 'offline'
    }

/** 统一带上同源 Cookie；网络异常统一返回 null，由调用方判定离线 */
async function request(input: string, init?: RequestInit): Promise<Response | null> {
  try {
    return await fetch(input, { credentials: 'same-origin', cache: 'no-store', ...init })
  } catch {
    return null
  }
}

function normalizeUser(raw: unknown): SessionUser | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as { username?: unknown; role?: unknown }
  if (typeof item.username !== 'string' || item.username.length === 0) return null
  const role: Role = item.role === 'admin' ? 'admin' : 'user'
  return { username: item.username, role }
}

/** 查询当前会话；服务器不可达时返回 offline，前端可用本地缓存离线进入 */
export async function fetchSession(): Promise<SessionResult> {
  const response = await request(SESSION_ENDPOINT)
  if (!response) return { status: 'offline' }
  if (!response.ok) return { status: 'offline' }
  try {
    const payload = (await response.json()) as { authorized?: boolean; user?: unknown }
    if (payload.authorized === true) {
      const user = normalizeUser(payload.user)
      if (user) return { status: 'online', user }
    }
    return { status: 'anonymous' }
  } catch {
    return { status: 'offline' }
  }
}

/** 用户名 + 密码登录 */
export async function login(username: string, password: string): Promise<LoginResult> {
  const response = await request(LOGIN_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  if (!response) return { ok: false, reason: 'offline' }
  if (response.status === 429) return { ok: false, reason: 'rate-limited' }
  if (!response.ok) return { ok: false, reason: 'invalid' }
  try {
    const payload = (await response.json()) as { user?: unknown }
    const user = normalizeUser(payload.user)
    if (!user) return { ok: false, reason: 'invalid' }
    rememberLastUser(user)
    return { ok: true, user }
  } catch {
    return { ok: false, reason: 'invalid' }
  }
}

/** 自助注册：成功后服务端已签发会话，直接进入应用 */
export async function register(username: string, password: string): Promise<RegisterResult> {
  const response = await request('/api/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-requested-with': 'word-adventure' },
    body: JSON.stringify({ username, password }),
  })
  if (!response) return { ok: false, reason: 'offline' }
  if (!response.ok) {
    let code = ''
    try {
      const payload = (await response.json()) as { code?: unknown }
      code = typeof payload.code === 'string' ? payload.code : ''
    } catch {
      code = ''
    }
    if (response.status === 429) {
      return { ok: false, reason: code === 'too-many-attempts' ? 'rate-limited' : 'daily-limit' }
    }
    if (response.status === 400 && code === 'invalid-username') {
      return { ok: false, reason: 'invalid-username' }
    }
    if (response.status === 400) return { ok: false, reason: 'invalid-password' }
    if (response.status === 409) return { ok: false, reason: 'rejected' }
    if (response.status === 401) return { ok: false, reason: 'rejected' }
    return { ok: false, reason: 'offline' }
  }
  try {
    const payload = (await response.json()) as { user?: unknown }
    const user = normalizeUser(payload.user)
    if (!user) return { ok: false, reason: 'offline' }
    rememberLastUser(user)
    return { ok: true, user }
  } catch {
    return { ok: false, reason: 'offline' }
  }
}

/** 退出登录：作废服务端会话并清除本地记住的用户 */
export async function logout(): Promise<void> {
  await request(SESSION_ENDPOINT, { method: 'DELETE' })
  forgetLastUser()
}

/* ------------------------------ 用户管理（仅超级管理员） ------------------------------ */

export interface AccountUser extends SessionUser {
  createdAt: string
  lastLoginAt: string
  clearedLevels: number
}

export type UsersResult =
  | { ok: true; users: AccountUser[] }
  | { ok: false; reason: 'unauthorized' | 'forbidden' | 'offline' }

function normalizeAccountUser(raw: unknown): AccountUser | null {
  const user = normalizeUser(raw)
  if (!user) return null
  const extra = raw as { createdAt?: unknown; lastLoginAt?: unknown; clearedLevels?: unknown }
  const cleared = Number(extra.clearedLevels)
  return {
    ...user,
    createdAt: typeof extra.createdAt === 'string' ? extra.createdAt : '',
    lastLoginAt: typeof extra.lastLoginAt === 'string' ? extra.lastLoginAt : '',
    clearedLevels: Number.isFinite(cleared) ? Math.max(0, Math.floor(cleared)) : 0,
  }
}

/** 读取账号列表 */
export async function fetchUsers(): Promise<UsersResult> {
  const response = await request('/api/users')
  if (!response) return { ok: false, reason: 'offline' }
  if (response.status === 401) return { ok: false, reason: 'unauthorized' }
  if (response.status === 403) return { ok: false, reason: 'forbidden' }
  if (!response.ok) return { ok: false, reason: 'offline' }
  try {
    const payload = (await response.json()) as { users?: unknown }
    if (!Array.isArray(payload.users)) return { ok: false, reason: 'offline' }
    const users = payload.users
      .map(normalizeAccountUser)
      .filter((user): user is AccountUser => user !== null)
    return { ok: true, users }
  } catch {
    return { ok: false, reason: 'offline' }
  }
}

export type CreateUserResult =
  | { ok: true; user: AccountUser }
  | {
      ok: false
      reason: 'invalid-username' | 'invalid-password' | 'exists' | 'unauthorized' | 'forbidden' | 'offline'
    }

/** 创建普通用户 */
export async function createUser(username: string, password: string): Promise<CreateUserResult> {
  const response = await request('/api/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  if (!response) return { ok: false, reason: 'offline' }
  if (response.status === 401) return { ok: false, reason: 'unauthorized' }
  if (response.status === 403) return { ok: false, reason: 'forbidden' }
  if (response.status === 409) return { ok: false, reason: 'exists' }
  if (response.status === 400) {
    // 服务端返回结构化错误码，按码分支，不再靠响应文本猜
    let code = ''
    try {
      const payload = (await response.json()) as { code?: unknown }
      code = typeof payload.code === 'string' ? payload.code : ''
    } catch {
      code = ''
    }
    if (code === 'invalid-username') return { ok: false, reason: 'invalid-username' }
    if (code === 'invalid-password') return { ok: false, reason: 'invalid-password' }
    return { ok: false, reason: 'invalid-password' }
  }
  if (!response.ok) return { ok: false, reason: 'offline' }
  try {
    const payload = (await response.json()) as { user?: unknown }
    const user = normalizeAccountUser(payload.user)
    if (!user) return { ok: false, reason: 'offline' }
    return { ok: true, user }
  } catch {
    return { ok: false, reason: 'offline' }
  }
}

export type ModifyUserResult =
  | { ok: true }
  | {
      ok: false
      reason:
        | 'invalid-password'
        | 'not-found'
        | 'self'
        | 'last-admin'
        | 'unauthorized'
        | 'forbidden'
        | 'offline'
    }

/** 读取响应体里的 error 文本，用于区分 400 的具体原因 */
async function readErrorText(response: Response): Promise<string> {
  try {
    return JSON.stringify(await response.json())
  } catch {
    return ''
  }
}

/** 重置指定账号的密码（仅超级管理员） */
export async function resetUserPassword(username: string, password: string): Promise<ModifyUserResult> {
  const response = await request(`/api/users/${encodeURIComponent(username)}/password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password }),
  })
  if (!response) return { ok: false, reason: 'offline' }
  if (response.status === 401) return { ok: false, reason: 'unauthorized' }
  if (response.status === 403) return { ok: false, reason: 'forbidden' }
  if (response.status === 404) return { ok: false, reason: 'not-found' }
  if (response.status === 400) return { ok: false, reason: 'invalid-password' }
  if (!response.ok) return { ok: false, reason: 'offline' }
  return { ok: true }
}

/** 删除指定账号及其学习数据（仅超级管理员） */
export async function deleteUser(username: string): Promise<ModifyUserResult> {
  const response = await request(`/api/users/${encodeURIComponent(username)}`, { method: 'DELETE' })
  if (!response) return { ok: false, reason: 'offline' }
  if (response.status === 401) return { ok: false, reason: 'unauthorized' }
  if (response.status === 403) return { ok: false, reason: 'forbidden' }
  if (response.status === 404) return { ok: false, reason: 'not-found' }
  if (response.status === 400) {
    const text = await readErrorText(response)
    if (text.includes('last admin')) return { ok: false, reason: 'last-admin' }
    return { ok: false, reason: 'self' }
  }
  if (!response.ok) return { ok: false, reason: 'offline' }
  return { ok: true }
}
