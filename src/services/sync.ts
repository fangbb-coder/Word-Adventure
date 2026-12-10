import type { GameData } from '../types'
import { markLocalClean } from './storage'

export type SyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'unauthorized'

const ENDPOINT = '/api/data'
/** 账号代次：退出/切换时递增并 abort 旧账号的在途请求 */
let syncEpoch = 0
let epochController = new AbortController()
/** 服务端要求的自定义请求头，用于阻断跨站写入；这里不含任何密钥 */
const CLIENT_HEADERS: Record<string, string> = { 'x-requested-with': 'word-adventure' }

export interface RemoteData {
  data: GameData
  revision: number
}

/** 拉取结果的五种状态：调用方必须分别处理，不能再折叠成 null */
export type FetchStatus = 'ok' | 'empty' | 'unauthorized' | 'offline' | 'invalid' | 'stale'

export interface FetchResult {
  status: FetchStatus
  /** status 为 ok 时才有 */
  data?: GameData
  revision?: number
}

/** 统一带上同源 Cookie（服务端下发的 HttpOnly 会话），任何情况下都不在 JS 里保存凭据 */
async function request(input: string, init?: RequestInit): Promise<Response | null> {
  try {
    return await fetch(input, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      signal: epochController.signal,
    })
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
  syncEpoch += 1
  epochController.abort()
  epochController = new AbortController()
}

/** 当前账号同步代次；gameStore 在 await 后用它判断结果是否仍属于当前账号 */
export function getSyncEpoch(): number {
  return syncEpoch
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
  const epoch = syncEpoch
  const response = await request(ENDPOINT)
  if (epoch !== syncEpoch) return { status: 'stale' }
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
    if (epoch !== syncEpoch) return { status: 'stale' }
    if (!payload.data) {
      serverRevision = 0
      return { status: 'empty' }
    }
    serverRevision = payload.revision ?? 0
    return { status: 'ok', data: payload.data, revision: serverRevision }
  } catch {
    // abort 或账号切换导致的读取失败不能被误报成服务端数据无效
    if (epoch !== syncEpoch) return { status: 'stale' }
    return { status: 'invalid' }
  }
}

export type PushResult = 'ok' | 'unauthorized' | 'offline' | 'conflict' | 'stale'

/** 全量上传本地学习数据，带上一次拉取的 revision 做乐观锁；冲突时返回 conflict 由调用方重新拉取 */
export async function pushRemote(data: GameData): Promise<PushResult> {
  const epoch = syncEpoch
  const response = await request(ENDPOINT, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...CLIENT_HEADERS },
    body: JSON.stringify({ data, baseRevision: serverRevision }),
  })
  if (epoch !== syncEpoch) return 'stale'
  if (!response) return 'offline'
  if (response.status === 401) return 'unauthorized'
  if (response.status === 409) {
    // 乐观锁冲突：服务端在 409 响应体里带回它当前的 revision，
    // 必须采用它作为新基线，否则会一直拿旧基线去撞 409，数据永远同步不上去
    try {
      const payload = (await response.json()) as { revision?: number }
      if (epoch !== syncEpoch) return 'stale'
      if (Number.isFinite(payload.revision)) serverRevision = payload.revision as number
    } catch {
      if (epoch !== syncEpoch) return 'stale'
      // 响应体解析失败不影响判定，revision 下次拉取时会自动纠正
    }
    return 'conflict'
  }
  if (!response.ok) return 'offline'
  try {
    const payload = (await response.json()) as { revision?: number }
    if (epoch !== syncEpoch) return 'stale'
    if (Number.isFinite(payload.revision)) serverRevision = payload.revision as number
  } catch {
    if (epoch !== syncEpoch) return 'stale'
    // 响应体解析失败不影响写入结果，revision 下次拉取时会自动纠正
  }
  return 'ok'
}

/** 用一份备份数据覆盖当前用户的服务器数据（导入恢复） */
export async function importRemote(data: GameData): Promise<PushResult> {
  const epoch = syncEpoch
  const response = await request(`${ENDPOINT}/import`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...CLIENT_HEADERS },
    body: JSON.stringify({ data }),
  })
  if (epoch !== syncEpoch) return 'stale'
  if (!response) return 'offline'
  if (response.status === 401) return 'unauthorized'
  if (!response.ok) return 'offline'
  try {
    const payload = (await response.json()) as { revision?: number }
    if (epoch !== syncEpoch) return 'stale'
    if (Number.isFinite(payload.revision)) serverRevision = payload.revision as number
  } catch {
    if (epoch !== syncEpoch) return 'stale'
    // 忽略响应体解析失败
  }
  return 'ok'
}

/**
 * 监听浏览器网络恢复事件。
 * 离线时排队失败的上传会被丢弃，这里在重新联网后通知外层触发一次 pull，
 * 让本地 dirty 数据随 pull 重新上传，而不是只能等用户再做一次操作。
 */
export function onNetworkReconnect(handler: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const onOnline = () => {
    if (navigator.onLine) handler()
  }
  window.addEventListener('online', onOnline)
  return () => window.removeEventListener('online', onOnline)
}

export function syncStatusFromPush(result: PushResult): SyncStatus {
  if (result === 'stale') return 'idle'
  if (result === 'ok') return 'synced'
  if (result === 'unauthorized') return 'unauthorized'
  if (result === 'conflict') return 'syncing'
  return 'offline'
}

interface PendingPush {
  data: GameData
  seq: number
  epoch: number
  onStatus: (status: SyncStatus) => void
  onConflict?: () => void
}

let timer: number | null = null
let inFlight = false
let pending: PendingPush | null = null
let idleWaiters: Array<() => void> = []

/** 取消尚未发出的上传（例如服务器数据更新、本地被覆盖时） */
export function cancelPush(): void {
  pending = null
  if (typeof window !== 'undefined' && timer) {
    window.clearTimeout(timer)
    timer = null
  }
}

/** 等待当前上传结束；pull 从服务器合并前调用，避免旧 PUT 与新 GET 交叉。 */
export async function waitForPushIdle(): Promise<void> {
  if (!inFlight) return
  await new Promise<void>((resolve) => idleWaiters.push(resolve))
}

/**
 * 合并短时间内的多次修改后上传。
 * seq 是账号本地修改序号：只有服务器确认了该序号对应的快照，才能清除 dirty；
 * 若上传期间又有新修改，旧请求成功不会把新修改误标成已同步。
 */
export function schedulePush(
  data: GameData,
  seq: number,
  onStatus: (status: SyncStatus) => void,
  onConflict?: () => void,
): void {
  pending = { data, seq, epoch: syncEpoch, onStatus, onConflict }
  if (typeof window === 'undefined') return
  if (timer) window.clearTimeout(timer)
  timer = window.setTimeout(() => void drain(), 700)
}

async function drain(): Promise<void> {
  if (inFlight) return
  inFlight = true
  try {
    while (pending) {
      const job = pending
      pending = null
      if (job.epoch !== syncEpoch) continue
      job.onStatus('syncing')
      const result = await pushRemote(job.data)
      // 账号已切换时，旧请求既不能清新账号的 dirty，也不能改新账号状态
      if (job.epoch !== syncEpoch || result === 'stale') continue
      if (result === 'ok') markLocalClean(job.seq)
      if (result === 'conflict') {
        job.onStatus('syncing')
        job.onConflict?.()
        continue
      }
      job.onStatus(syncStatusFromPush(result))
    }
  } finally {
    inFlight = false
    const waiters = idleWaiters
    idleWaiters = []
    for (const resolve of waiters) resolve()
  }
}