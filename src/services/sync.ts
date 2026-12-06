import type { GameData } from '../types'

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'unauthorized'

const ENDPOINT = '/api/data'
/** 服务端要求的自定义请求头，用于阻断跨站写入；这里不含任何密钥 */
const CLIENT_HEADERS: Record<string, string> = { 'x-requested-with': 'word-adventure' }

export interface RemoteData {
  data: GameData
  revision: number
}

/** 拉取结果的五种状态：调用方必须分别处理，不能再折叠成 null */
export type FetchStatus = 'ok' | 'empty' | 'unauthorized' | 'offline' | 'invalid'

export interface FetchResult {
  status: FetchStatus
  /** status 为 ok 时才有 */
  data?: GameData
  revision?: number
}

/** 统一带上同源 Cookie（服务端下发的 HttpOnly 会话），任何情况下都不在 JS 里保存凭据 */
async function request(input: string, init?: RequestInit): Promise<Response | null> {
  try {
    return await fetch(input, { credentials: 'same-origin', cache: 'no-store', ...init })
  } catch {
    return null
  }
}

/** 最近一次从服务器拿到的 revision，作为下次写入的乐观锁基线 */
let serverRevision = 0

/**
 * 切换账号时必须重置基线。
 * 乐观锁基线属于「某个账号的服务器状态」，跨账号复用会让新账号带着别人的
 * revision 去写入，服务端因此持续返回 409，学习数据永远落不了盘。
 */
export function resetSyncRevision(): void {
  serverRevision = 0
}

/**
 * 拉取服务器上的学习数据。
 * 五种结果必须分开处理：
 * - ok：拿到数据，可以比较新旧；
 * - empty：服务器明确没有数据，这是唯一允许首次上传的场景；
 * - unauthorized：登录已失效，不能上传（否则会拿旧数据覆盖服务器）；
 * - offline：网络不通，不能上传；
 * - invalid：服务端返回了无法理解的响应，同样不能上传。
 */
export async function fetchRemote(): Promise<FetchResult> {
  const response = await request(ENDPOINT)
  // 网络失败：离线
  if (!response) return { status: 'offline' }
  // 204：服务器明确表示该账号还没有任何数据，乐观锁基线归零
  if (response.status === 204) {
    serverRevision = 0
    return { status: 'empty' }
  }
  // 登录失效：与服务端数据无关，不能触发上传
  if (response.status === 401) return { status: 'unauthorized' }
  if (!response.ok) return { status: 'invalid' }
  try {
    const payload = (await response.json()) as { data?: GameData; revision?: number }
    if (!payload.data) {
      serverRevision = 0
      return { status: 'empty' }
    }
    serverRevision = payload.revision ?? 0
    return { status: 'ok', data: payload.data, revision: serverRevision }
  } catch {
    return { status: 'invalid' }
  }
}

export type PushResult = 'ok' | 'unauthorized' | 'offline' | 'conflict'

/** 全量上传本地学习数据，带上一次拉取的 revision 做乐观锁；冲突时返回 conflict 由调用方重新拉取 */
export async function pushRemote(data: GameData): Promise<PushResult> {
  const response = await request(ENDPOINT, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...CLIENT_HEADERS },
    body: JSON.stringify({ data, baseRevision: serverRevision }),
  })
  if (!response) return 'offline'
  if (response.status === 401) return 'unauthorized'
  if (response.status === 409) {
    // 乐观锁冲突：服务端在 409 响应体里带回它当前的 revision，
    // 必须采用它作为新基线，否则会一直拿旧基线去撞 409，数据永远同步不上去
    try {
      const payload = (await response.json()) as { revision?: number }
      if (Number.isFinite(payload.revision)) serverRevision = payload.revision as number
    } catch {
      // 响应体解析失败不影响判定，revision 下次拉取时会自动纠正
    }
    return 'conflict'
  }
  if (!response.ok) return 'offline'
  try {
    const payload = (await response.json()) as { revision?: number }
    if (Number.isFinite(payload.revision)) serverRevision = payload.revision as number
  } catch {
    // 响应体解析失败不影响写入结果，revision 下次拉取时会自动纠正
  }
  return 'ok'
}

/** 用一份备份数据覆盖当前用户的服务器数据（导入恢复） */
export async function importRemote(data: GameData): Promise<PushResult> {
  const response = await request(`${ENDPOINT}/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...CLIENT_HEADERS },
    body: JSON.stringify({ data }),
  })
  if (!response) return 'offline'
  if (response.status === 401) return 'unauthorized'
  if (!response.ok) return 'offline'
  try {
    const payload = (await response.json()) as { revision?: number }
    if (Number.isFinite(payload.revision)) serverRevision = payload.revision as number
  } catch {
    // 忽略
  }
  return 'ok'
}

export function syncStatusFromPush(result: PushResult): SyncStatus {
  if (result === 'ok') return 'synced'
  if (result === 'unauthorized') return 'unauthorized'
  if (result === 'conflict') return 'syncing'
  return 'offline'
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

/** 合并短时间内的多次修改后上传，避免频繁请求；冲突时交给 onConflict 重新拉取合并 */
export function schedulePush(
  data: GameData,
  onStatus: (status: SyncStatus) => void,
  onConflict?: () => void,
): void {
  pending = data
  if (typeof window === 'undefined') return
  if (timer) window.clearTimeout(timer)
  timer = window.setTimeout(() => void flush(onStatus, onConflict), 700)
}

async function flush(
  onStatus: (status: SyncStatus) => void,
  onConflict?: () => void,
): Promise<void> {
  if (inFlight || !pending) return
  inFlight = true
  const payload = pending
  pending = null
  onStatus('syncing')
  const result = await pushRemote(payload)
  inFlight = false
  // 乐观锁冲突：说明服务器已有更新版本，停止上传，交由 pullFromServer 按 updatedAt 合并
  if (result === 'conflict') {
    onStatus('syncing')
    onConflict?.()
    return
  }
  onStatus(syncStatusFromPush(result))
  if (pending) void flush(onStatus, onConflict)
}
