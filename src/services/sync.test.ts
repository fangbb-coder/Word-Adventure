import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GameData } from '../types'
import {
  clearStorageUser,
  noteLocalMutation,
  readLocalSyncMeta,
  setStorageUser,
} from './storage'
import { cancelPush, fetchRemote, pushRemote, resetSyncRevision, schedulePush } from './sync'

/** 构造一份合法的学习数据 */
function makeData(): GameData {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    nickname: '小冒险家',
    level: 1,
    xp: 0,
    coins: 0,
    inventory: {},
    totalFeeds: 0,
    streak: 0,
    lastStudyDate: '',
    pet: { name: '小狐狸', level: 1, xp: 0, fullness: 0, lastFedAt: '' },
    levelClears: {},
    wordProgress: {},
    wrongBook: [],
    dailyTask: { date: '2026-12-05', clearedLevels: 0, claimed: false, earnedPoints: 0 },
    claimedSessions: [],
    customBooks: [],
    settings: { pin: '1234', sound: true, reduceMotion: false, startUnit: 1, autoSpeak: true },
    lastResult: null,
  }
}

/** 造一个最小可用的 fetch 响应 */
function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }
}

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  resetSyncRevision()
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/** 取最近一次 PUT 请求体里的 baseRevision */
function lastBaseRevision(): number {
  const calls = fetchMock.mock.calls
  const body = JSON.parse(String(calls[calls.length - 1][1].body))
  return body.baseRevision
}

describe('拉取结果的五种状态', () => {
  it('拿到数据时返回 ok', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: makeData(), revision: 3 }))
    const result = await fetchRemote()
    expect(result.status).toBe('ok')
    expect(result.revision).toBe(3)
  })

  it('服务器返回 204 表示该账号还没有数据', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(null, 204))
    expect((await fetchRemote()).status).toBe('empty')
  })

  it('401 返回 unauthorized，不当成离线', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'unauthorized' }, 401))
    expect((await fetchRemote()).status).toBe('unauthorized')
  })

  it('网络不通返回 offline', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network down'))
    expect((await fetchRemote()).status).toBe('offline')
  })

  it('服务端返回无法理解的响应时返回 invalid', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'boom' }, 500))
    expect((await fetchRemote()).status).toBe('invalid')
  })
})

describe('同步乐观锁基线', () => {
  it('服务器返回 204（该账号还没有数据）时把基线归零', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(null, 204))
    expect((await fetchRemote()).status).toBe('empty')

    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, revision: 1 }))
    expect(await pushRemote(makeData())).toBe('ok')
    expect(lastBaseRevision()).toBe(0)
  })

  it('拉取成功后基线更新为服务端 revision', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: makeData(), revision: 5 }))
    const remote = await fetchRemote()
    expect(remote.revision).toBe(5)

    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, revision: 6 }))
    await pushRemote(makeData())
    expect(lastBaseRevision()).toBe(5)
  })

  it('409 冲突时采用服务端返回的 revision 作为新基线', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'revision conflict', revision: 7 }, 409))
    expect(await pushRemote(makeData())).toBe('conflict')

    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, revision: 8 }))
    expect(await pushRemote(makeData())).toBe('ok')
    expect(lastBaseRevision()).toBe(7)
  })

  it('resetSyncRevision 会把基线清零', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: makeData(), revision: 9 }))
    await fetchRemote()

    resetSyncRevision()
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, revision: 10 }))
    await pushRemote(makeData())
    expect(lastBaseRevision()).toBe(0)
  })

  it('换账号后写入不会带上一个账号的 revision（跨账号污染回归）', async () => {
    // 账号 A：服务器上有数据，revision 2
    fetchMock.mockResolvedValueOnce(jsonResponse({ data: makeData(), revision: 2 }))
    await fetchRemote()
    // 账号 B：服务器返回 204，表示这个账号还没有任何数据
    fetchMock.mockResolvedValueOnce(jsonResponse(null, 204))
    await fetchRemote()
    // 账号 B 写入时基线必须是 0，否则服务端会一直返回 409，数据永远落不了盘
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, revision: 1 }))
    expect(await pushRemote(makeData())).toBe('ok')
    expect(lastBaseRevision()).toBe(0)
  })
})


describe('上传调度与本地修改序号', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    setStorageUser('tester')
  })

  afterEach(() => {
    vi.useRealTimers()
    clearStorageUser()
  })

  it('上传成功后按序号把本地标记为已同步', async () => {
    const seq = noteLocalMutation()
    expect(readLocalSyncMeta().dirty).toBe(true)
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, revision: 1 }))
    const onStatus = vi.fn()
    schedulePush(makeData(), seq, onStatus)
    await vi.advanceTimersByTimeAsync(800)
    expect(readLocalSyncMeta().dirty).toBe(false)
    expect(onStatus).toHaveBeenLastCalledWith('synced')
  })

  it('上传期间新增的修改不会被旧请求清掉', async () => {
    const seq = noteLocalMutation()
    const release: { current?: (value: unknown) => void } = {}
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release.current = resolve
        }),
    )
    const onStatus = vi.fn()
    schedulePush(makeData(), seq, onStatus)
    await vi.advanceTimersByTimeAsync(800)
    // 请求还在路上：本地又改了一次
    noteLocalMutation()
    release.current?.(jsonResponse({ ok: true, revision: 1 }))
    await vi.advanceTimersByTimeAsync(50)
    expect(readLocalSyncMeta().dirty).toBe(true)
  })

  it('账号切换后旧上传的结果不再生效', async () => {
    const seq = noteLocalMutation()
    const release: { current?: (value: unknown) => void } = {}
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release.current = resolve
        }),
    )
    const onStatus = vi.fn()
    schedulePush(makeData(), seq, onStatus)
    await vi.advanceTimersByTimeAsync(800)
    resetSyncRevision()
    release.current?.(jsonResponse({ ok: true, revision: 1 }))
    await vi.advanceTimersByTimeAsync(50)
    expect(onStatus).not.toHaveBeenCalledWith('synced')
    expect(readLocalSyncMeta().dirty).toBe(true)
  })

  it('取消尚未发出的上传后不会再发请求', async () => {
    const seq = noteLocalMutation()
    const onStatus = vi.fn()
    schedulePush(makeData(), seq, onStatus)
    cancelPush()
    await vi.advanceTimersByTimeAsync(800)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
