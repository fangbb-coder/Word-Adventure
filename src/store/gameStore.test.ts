import { beforeEach, describe, expect, it, vi } from 'vitest'

// 隔离网络：同步服务在测试里不需要真的发请求
vi.mock('../services/sync', () => ({
  fetchRemote: vi.fn(async () => ({ status: 'empty' as const })),
  pushRemote: vi.fn(async () => 'ok'),
  schedulePush: vi.fn(),
  cancelPush: vi.fn(),
  resetSyncRevision: vi.fn(),
  syncStatusFromPush: vi.fn(() => 'synced'),
}))

import { WORDS } from '../data/words'
import { resetSyncRevision } from '../services/sync'
import { createDefaultData } from '../services/storage'
import { useGame } from '../store/gameStore'

beforeEach(() => {
  localStorage.clear()
  vi.mocked(resetSyncRevision).mockClear()
  useGame.setState({ ...createDefaultData(), syncStatus: 'idle' })
})

describe('切换账号', () => {
  it('activateUser 会把同步的乐观锁基线归零', () => {
    useGame.getState().activateUser()
    expect(resetSyncRevision).toHaveBeenCalled()
  })

  it('deactivateUser 也会把基线归零', () => {
    useGame.getState().deactivateUser()
    expect(resetSyncRevision).toHaveBeenCalled()
  })
})

describe('recordAnswer', () => {
  it('答错后学习进度里保留词条 id', () => {
    useGame.getState().recordAnswer('doctor', false)
    const progress = useGame.getState().wordProgress['doctor']
    expect(progress.wordId).toBe('doctor')
    expect(progress.incorrectCount).toBe(1)
    expect(progress.consecutiveCorrect).toBe(0)
  })

  it('答对的词也能按 wordId 找回词条（家长中心"高频错词"依赖它）', () => {
    useGame.getState().recordAnswer('doctor', true)
    const item = useGame.getState().wordProgress['doctor']
    expect(WORDS.find((word) => word.id === item.wordId)?.word).toBe('doctor')
  })

  it('答错进错词本，掌握度上来后移出', () => {
    useGame.getState().recordAnswer('doctor', false)
    expect(useGame.getState().wrongBook).toContain('doctor')
    useGame.getState().recordAnswer('doctor', true)
    useGame.getState().recordAnswer('doctor', true)
    expect(useGame.getState().wordProgress['doctor'].masteryLevel).toBe(2)
    expect(useGame.getState().wrongBook).not.toContain('doctor')
  })
})

describe('completeLevel 结算', () => {
  it('同一场练习重复结算不会重复发奖', () => {
    const first = useGame.getState().completeLevel(1, 8, 8, true, 'session-a')
    const coinsAfterFirst = useGame.getState().coins
    const xpAfterFirst = useGame.getState().xp
    const second = useGame.getState().completeLevel(1, 8, 8, true, 'session-a')

    expect(useGame.getState().coins).toBe(coinsAfterFirst)
    expect(useGame.getState().xp).toBe(xpAfterFirst)
    expect(second.coins).toBe(first.coins)
    expect(second.sessionId).toBe('session-a')
  })

  it('换一场练习（不同结算 ID）会正常发奖', () => {
    useGame.getState().completeLevel(1, 8, 8, true, 'session-a')
    const coins = useGame.getState().coins
    const second = useGame.getState().completeLevel(1, 8, 8, true, 'session-b')
    expect(second.coins).toBeGreaterThan(0)
    expect(useGame.getState().coins).toBeGreaterThan(coins)
  })

  it('未学完本关时不记录通关', () => {
    useGame.getState().completeLevel(1, 8, 8, false, 'session-a')
    expect(useGame.getState().levelClears['1']).toBeUndefined()
  })

  it('通关后记录星级与最佳正确率', () => {
    useGame.getState().completeLevel(1, 8, 8, true, 'session-a')
    expect(useGame.getState().levelClears['1'].stars).toBe(3)
    expect(useGame.getState().levelClears['1'].bestAccuracy).toBe(1)
  })
})

describe('商店与喂养', () => {
  it('金币不够时买不了食物', () => {
    expect(useGame.getState().buyFood('cake')).toBe('no-points')
    expect(useGame.getState().inventory['cake']).toBeUndefined()
  })

  it('买下食物后可以喂，饱食度与喂养次数上升', () => {
    useGame.setState({ coins: 100 })
    expect(useGame.getState().buyFood('apple')).toBe('ok')
    expect(useGame.getState().inventory['apple']).toBe(1)
    expect(useGame.getState().coins).toBe(80)

    const before = useGame.getState().pet.fullness
    expect(useGame.getState().feedPet('apple')).toBe('ok')
    expect(useGame.getState().pet.fullness).toBeGreaterThan(before)
    expect(useGame.getState().totalFeeds).toBe(1)
    expect(useGame.getState().inventory['apple']).toBeUndefined()
  })

  it('没有食物时喂不了', () => {
    expect(useGame.getState().feedPet('apple')).toBe('no-food')
  })

  it('未知食物 id 不会破坏状态', () => {
    expect(useGame.getState().buyFood('unknown')).toBe('unknown')
    expect(useGame.getState().feedPet('unknown')).toBe('no-food')
  })
})
