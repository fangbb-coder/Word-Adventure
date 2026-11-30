import type { GameData } from '../types'

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'unauthorized'

const ENDPOINT = '/api/data'
const SESSION_ENDPOINT = '/api/session'
/** 服务端要求的自定义请求头，用于阻断跨站写入；这里不含任何密钥 */
const CLIENT_HEADERS: Record<string, string> = { 'x-requested-with': 'word-adventure' }

export interface RemoteData {
  data: GameData
  revision: number
}

/** 统一带上同源 Cookie（服务端下发的 HttpOnly 会话），任何情况下都不在 JS 里保存密钥 */
async function request(input: string, init?: RequestInit): Promise<Response | null> {
  try {
    return await fetch(input, { credentials: 'same-origin', cache: 'no-store', ...init })
  } catch {
    return null
  }
}

/** 用同步口令向服务端换取会话 Cookie；口令只在本次请求中短暂出现，不写入存储 */
export async function authorizeSync(code: string): Promise<boolean> {
  const response = await request(SESSION_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  })
  return Boolean(response?.ok)
}

/** 当前设备是否已授权 */
export async function checkSyncAuthorized(): Promise<boolean> {
  const response = await request(SESSION_ENDPOINT, { method: 'GET' })
  if (!response?.ok) return false
  try {
    const payload = (await response.json()) as { authorized?: boolean }
    return payload.authorized === true
  } catch {
    return false
  }
}

/** 解除本设备授权（服务端注销会话并清除 Cookie） */
export async function clearSyncSession(): Promise<void> {
  await request(SESSION_ENDPOINT, { method: 'DELETE' })
}

/** 拉取服务器上的学习数据；无数据、未授权或网络失败返回 null */
export async function fetchRemote(): Promise<RemoteData | null> {
  const response = await request(ENDPOINT)
  if (!response || response.status === 204 || !response.ok) return null
  try {
    const payload = (await response.json()) as { data?: GameData; revision?: number }
    if (!payload.data) return null
    return { data: payload.data, revision: payload.revision ?? 0 }
  } catch {
    return null
  }
}

export type PushResult = 'ok' | 'unauthorized' | 'offline'

/** 全量上传本地学习数据 */
export async function pushRemote(data: GameData): Promise<PushResult> {
  const response = await request(ENDPOINT, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...CLIENT_HEADERS },
    body: JSON.stringify({ data }),
  })
  if (!response) return 'offline'
  if (response.status === 401) return 'unauthorized'
  return response.ok ? 'ok' : 'offline'
}

export function syncStatusFromPush(result: PushResult): SyncStatus {
  if (result === 'ok') return 'synced'
  return result === 'unauthorized' ? 'unauthorized' : 'offline'
}

let timer: number | null = null
let inFlight = false
let pending: GameData | null = null

/** 取消尚未发出的上传（例如服务器数据更新、本地被覆盖时） */
export function cancelPush(): void {
  pending = null
  if (typeof window !== 'undefined' && timer) {
    window.clearTimeout(timer)
    timer = null
  }
}

/** 合并短时间内的多次修改后上传，避免频繁请求 */
export function schedulePush(data: GameData, onStatus: (status: SyncStatus) => void): void {
  pending = data
  if (typeof window === 'undefined') return
  if (timer) window.clearTimeout(timer)
  timer = window.setTimeout(() => void flush(onStatus), 700)
}

async function flush(onStatus: (status: SyncStatus) => void): Promise<void> {
  if (inFlight || !pending) return
  inFlight = true
  const payload = pending
  pending = null
  onStatus('syncing')
  const result = await pushRemote(payload)
  inFlight = false
  onStatus(syncStatusFromPush(result))
  if (pending) void flush(onStatus)
}
