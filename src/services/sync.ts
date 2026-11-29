import type { GameData } from '../types'

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline'

const ENDPOINT = '/api/data'
/** 与服务器共享的密钥，构建时注入；未配置时同步视为离线，页面其余功能不受影响 */
const API_TOKEN = (import.meta.env.VITE_API_TOKEN as string | undefined) ?? ''
const AUTH_HEADERS: Record<string, string> = API_TOKEN ? { 'x-api-key': API_TOKEN } : {}

export interface RemoteData {
  data: GameData
  revision: number
}

/** 拉取服务器上的学习数据；无数据、未授权或网络失败返回 null */
export async function fetchRemote(): Promise<RemoteData | null> {
  if (!API_TOKEN) return null
  try {
    const response = await fetch(ENDPOINT, { cache: 'no-store', headers: AUTH_HEADERS })
    if (response.status === 204) return null
    if (!response.ok) return null
    const payload = (await response.json()) as { data?: GameData; revision?: number }
    if (!payload.data) return null
    return { data: payload.data, revision: payload.revision ?? 0 }
  } catch {
    return null
  }
}

/** 全量上传本地学习数据 */
export async function pushRemote(data: GameData): Promise<boolean> {
  if (!API_TOKEN) return false
  try {
    const response = await fetch(ENDPOINT, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', ...AUTH_HEADERS },
      body: JSON.stringify({ data }),
    })
    return response.ok
  } catch {
    return false
  }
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
  const ok = await pushRemote(payload)
  inFlight = false
  onStatus(ok ? 'synced' : 'offline')
  if (pending) void flush(onStatus)
}
