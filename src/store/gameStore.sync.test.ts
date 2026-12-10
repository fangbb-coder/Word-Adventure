import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// 隔离网络：同步服务在测试里不需要真的发请求
vi.mock('../services/sync', () => ({
  fetchRemote: vi.fn(async () => ({ status: 'empty' as const })),
  pushRemote: vi.fn(async () => 'ok'),
  schedulePush: vi.fn(),
  cancelPush: vi.fn(),
  resetSyncRevision: vi.fn(),
  getSyncEpoch: vi.fn(() => 0),
  waitForPushIdle: vi.fn(async () => {}),
  syncStatusFromPush: vi.fn(() => 'synced'),
}))

import { fetchRemote, pushRemote, schedulePush } from '../services/sync'
import {
  clearStorageUser,
  createDefaultData,
  markLocalClean,
  readLocalSyncMeta,
  saveData,
  setStorageUser,
} from '../services/storage'
import type { GameData, WordProgress } from '../types'
import { useGame } from './gameStore'

function progress(wordId: string): WordProgress {
  return {
    wordId,
    correctCount: 2,
    incorrectCount: 1,
    lastPracticedAt: '2026-12-09T00:00:00.000Z',
    nextReviewAt: '',
    consecutiveCorrect: 1,
    masteryLevel: 1,
  }
}

function remoteData(partial: Partial<GameData> = {}): GameData {
  return { ...createDefaultData(), updatedAt: '2026-12-09T00:00:00.000Z', ...partial }
}

describe('同步决策：本地未上传修改不被远端覆盖', () => {
  beforeEach(() => {
    localStorage.clear()
    setStorageUser('kid')
    vi.mocked(fetchRemote).mockReset()
    vi.mocked(pushRemote).mockReset()
    vi.mocked(schedulePush).mockClear()
    vi.mocked(fetchRemote).mockResolvedValue({ status: 'empty' })
    vi.mocked(pushRemote).mockResolvedValue('ok')
    useGame.setState({ ...createDefaultData(), syncStatus: 'idle', hydrated: false })
  })

  afterEach(() => {
    clearStorageUser()
  })

  it('远端时间更新但本地有未上传修改时按条目合并，不整份覆盖', async () => {
    useGame.getState().recordAnswer('doctor', false)
    expect(readLocalSyncMeta().dirty).toBe(true)

    vi.mocked(fetchRemote).mockResolvedValueOnce({
      status: 'ok',
      data: remoteData({ wordProgress: { apple: progress('apple') } }),
      revision: 3,
    })
    await useGame.getState().pullFromServer()

    const state = useGame.getState()
    expect(state.wordProgress.doctor).toBeDefined()
    expect(state.wordProgress.apple).toBeDefined()
    expect(vi.mocked(pushRemote)).toHaveBeenCalledTimes(1)
  })

  it('旧版本没有同步记录时按未知处理，不直接覆盖本地', async () => {
    const local = {
      ...createDefaultData(),
      updatedAt: '2026-12-01T00:00:00.000Z',
      wordProgress: { doctor: progress('doctor') },
    }
    saveData(local)
    useGame.setState({ ...local })
    expect(readLocalSyncMeta().dirty).toBeNull()

    vi.mocked(fetchRemote).mockResolvedValueOnce({
      status: 'ok',
      data: remoteData({ wordProgress: { apple: progress('apple') } }),
      revision: 2,
    })
    await useGame.getState().pullFromServer()

    const state = useGame.getState()
    expect(state.wordProgress.doctor).toBeDefined()
    expect(state.wordProgress.apple).toBeDefined()
  })

  it('本地确认已同步且远端更新时整份采纳远端', async () => {
    const local = { ...createDefaultData(), updatedAt: '2026-12-01T00:00:00.000Z' }
    saveData(local)
    markLocalClean()
    useGame.setState({ ...local })

    vi.mocked(fetchRemote).mockResolvedValueOnce({
      status: 'ok',
      data: remoteData({ wordProgress: { apple: progress('apple') } }),
      revision: 4,
    })
    await useGame.getState().pullFromServer()

    expect(useGame.getState().wordProgress.apple).toBeDefined()
    expect(vi.mocked(pushRemote)).not.toHaveBeenCalled()
  })

  it('新设备本地还没有快照时直接恢复云端数据，不发送空 updatedAt 的默认快照', async () => {
    vi.mocked(fetchRemote).mockResolvedValueOnce({
      status: 'ok',
      data: remoteData({ xp: 123 }),
      revision: 3,
    })

    await useGame.getState().pullFromServer()

    expect(vi.mocked(pushRemote)).not.toHaveBeenCalled()
    expect(useGame.getState().xp).toBe(123)
    expect(useGame.getState().updatedAt).toBe('2026-12-09T00:00:00.000Z')
  })

  it('本地已同步但远端 revision 更高时，即使远端 updatedAt 较旧也采纳远端', async () => {
    localStorage.setItem(
      'word-adventure:sync-meta:kid',
      JSON.stringify({ seq: 0, dirty: false, forceOverwrite: false, lastRemoteRevision: 5 }),
    )
    const local = {
      ...createDefaultData(),
      updatedAt: '2026-12-20T00:00:00.000Z',
      xp: 100,
    }
    saveData(local)
    useGame.setState({ ...local })

    vi.mocked(fetchRemote).mockResolvedValueOnce({
      status: 'ok',
      data: remoteData({ updatedAt: '2026-12-09T00:00:00.000Z', xp: 200 }),
      revision: 9,
    })

    await useGame.getState().pullFromServer()

    expect(vi.mocked(pushRemote)).not.toHaveBeenCalled()
    expect(useGame.getState().xp).toBe(200)
  })

  it('本地确认已同步但远端更旧时上传本地', async () => {
    localStorage.setItem(
      'word-adventure:sync-meta:kid',
      JSON.stringify({ seq: 0, dirty: false, forceOverwrite: false, lastRemoteRevision: 5 }),
    )
    const local = {
      ...createDefaultData(),
      updatedAt: '2026-12-20T00:00:00.000Z',
      wordProgress: { doctor: progress('doctor') },
    }
    saveData(local)
    useGame.setState({ ...local })

    vi.mocked(fetchRemote).mockResolvedValueOnce({ status: 'ok', data: remoteData(), revision: 4 })
    await useGame.getState().pullFromServer()

    expect(vi.mocked(pushRemote)).toHaveBeenCalledTimes(1)
    expect(useGame.getState().wordProgress.doctor).toBeDefined()
  })

  it('清零后的强制覆盖不会把远端旧进度合并回来', async () => {
    useGame.getState().recordAnswer('doctor', false)
    // 清零时的立即上传失败（离线），本地保留强制覆盖标记
    vi.mocked(pushRemote).mockResolvedValueOnce('offline')
    useGame.getState().reset()
    expect(readLocalSyncMeta().forceOverwrite).toBe(true)

    vi.mocked(fetchRemote).mockResolvedValueOnce({
      status: 'ok',
      data: remoteData({ wordProgress: { doctor: progress('doctor') } }),
      revision: 5,
    })
    vi.mocked(pushRemote).mockResolvedValueOnce('ok')
    await useGame.getState().pullFromServer()

    expect(useGame.getState().wordProgress.doctor).toBeUndefined()
    const pushed = vi.mocked(pushRemote).mock.calls.at(-1)?.[0]
    expect(pushed?.wordProgress.doctor).toBeUndefined()
  })

  it('切换教材时设置与进度清空在同一次本地修改里完成', () => {
    useGame.getState().recordAnswer('doctor', false)
    vi.mocked(schedulePush).mockClear()

    useGame.getState().switchTextbook('book-x', 3)

    const state = useGame.getState()
    expect(state.settings.textbookId).toBe('book-x')
    expect(state.settings.startUnit).toBe(3)
    expect(state.wordProgress).toEqual({})
    expect(state.wrongBook).toEqual([])
    expect(vi.mocked(schedulePush)).toHaveBeenCalledTimes(1)
    expect(readLocalSyncMeta().forceOverwrite).toBe(true)
  })

  it('本地修改会记录同步序号并交给调度器', () => {
    useGame.getState().recordAnswer('doctor', false)
    const meta = readLocalSyncMeta()
    expect(meta.dirty).toBe(true)
    expect(vi.mocked(schedulePush).mock.calls.at(-1)?.[1]).toBe(meta.seq)
  })
})
