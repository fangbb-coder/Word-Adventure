import { describe, expect, it } from 'vitest'
import type { CustomBook, GameData, WordProgress } from '../types'
import { mergeGameData } from './merge'

function progress(partial: Partial<WordProgress>): WordProgress {
  return {
    wordId: 'w',
    correctCount: 1,
    incorrectCount: 0,
    lastPracticedAt: '2026-12-01T00:00:00.000Z',
    nextReviewAt: '2026-12-10T00:00:00.000Z',
    consecutiveCorrect: 1,
    masteryLevel: 1,
    ...partial,
  }
}

function makeData(partial: Partial<GameData> = {}): GameData {
  return {
    schemaVersion: 1,
    updatedAt: '2026-12-01T00:00:00.000Z',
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
    dailyTask: { date: '2026-12-06', clearedLevels: 0, claimed: false, earnedPoints: 0 },
    claimedSessions: [],
    customBooks: [],
    settings: {
      pin: '',
      parentPinSet: false,
      sound: true,
      reduceMotion: false,
      startUnit: 1,
      autoSpeak: true,
    },
    lastResult: null,
    ...partial,
  }
}

describe('多设备冲突合并', () => {
  it('两台设备学的不同词，合并后都还在', () => {
    const remote = makeData({
      wordProgress: { a: progress({ wordId: 'a', correctCount: 2 }) },
    })
    const local = makeData({
      wordProgress: { b: progress({ wordId: 'b', correctCount: 1 }) },
    })
    const merged = mergeGameData(remote, local)
    expect(Object.keys(merged.wordProgress).sort()).toEqual(['a', 'b'])
  })

  it('同一个词两台都学过：计数取较大值，时间跟较新的一方', () => {
    const remote = makeData({
      wordProgress: {
        a: progress({
          wordId: 'a',
          correctCount: 3,
          incorrectCount: 1,
          lastPracticedAt: '2026-12-01T00:00:00.000Z',
        }),
      },
    })
    const local = makeData({
      wordProgress: {
        a: progress({
          wordId: 'a',
          correctCount: 5,
          incorrectCount: 0,
          lastPracticedAt: '2026-12-05T00:00:00.000Z',
        }),
      },
    })
    const merged = mergeGameData(remote, local)
    expect(merged.wordProgress.a.correctCount).toBe(5)
    expect(merged.wordProgress.a.incorrectCount).toBe(1)
    expect(merged.wordProgress.a.lastPracticedAt).toBe('2026-12-05T00:00:00.000Z')
  })

  it('通关记录取最好成绩', () => {
    const remote = makeData({
      levelClears: { '1': { stars: 3, bestAccuracy: 0.95, clearedAt: '2026-12-01' } },
    })
    const local = makeData({
      levelClears: { '1': { stars: 1, bestAccuracy: 0.6, clearedAt: '2026-12-05' } },
    })
    const merged = mergeGameData(remote, local)
    expect(merged.levelClears['1'].stars).toBe(3)
    expect(merged.levelClears['1'].bestAccuracy).toBeCloseTo(0.95)
    expect(merged.levelClears['1'].clearedAt).toBe('2026-12-05')
  })

  function customBook(id: string): CustomBook {
    return { id, name: `词书${id}`, words: [{ id, word: id, meaning: id }], createdAt: '2026-12-01' }
  }

  it('错词本与已发奖的结算 ID 取并集', () => {
    const remote = makeData({ wrongBook: ['a'], claimedSessions: ['s1'] })
    const local = makeData({ wrongBook: ['b'], claimedSessions: ['s2'] })
    const merged = mergeGameData(remote, local)
    expect(merged.wrongBook.sort()).toEqual(['a', 'b'])
    expect(merged.claimedSessions.sort()).toEqual(['s1', 's2'])
  })

  it('库存按道具取较大值，远端新增的道具不会被本地空库存覆盖', () => {
    const remote = makeData({ inventory: { drumstick: 3, apple: 2 } })
    const local = makeData({ inventory: { drumstick: 5 } })
    const merged = mergeGameData(remote, local)
    expect(merged.inventory).toEqual({ drumstick: 5, apple: 2 })
  })

  it('自定义词书按 id 取并集，远端新增的词书不会被本地覆盖丢失', () => {
    const remote = makeData({ customBooks: [customBook('remote')] })
    const local = makeData({ customBooks: [customBook('local')] })
    const merged = mergeGameData(remote, local)
    expect(merged.customBooks.map((book) => book.id).sort()).toEqual(['local', 'remote'])
  })

  it('金币、经验、喂养次数取较大值，任一设备挣到的都不会被抹掉', () => {
    const remote = makeData({ coins: 120, xp: 300, totalFeeds: 9 })
    const local = makeData({ coins: 40, xp: 50, totalFeeds: 2 })
    const merged = mergeGameData(remote, local)
    expect(merged.coins).toBe(120)
    expect(merged.xp).toBe(300)
    expect(merged.totalFeeds).toBe(9)
    expect(merged.level).toBe(4)
  })

  it('家长密码只有一方设过时，以设过的一方为准', () => {
    const remote = makeData({
      settings: {
        pin: '2345',
        parentPinSet: true,
        sound: true,
        reduceMotion: false,
        startUnit: 1,
        autoSpeak: true,
      },
    })
    const local = makeData()
    const merged = mergeGameData(remote, local)
    expect(merged.settings.pin).toBe('2345')
    expect(merged.settings.parentPinSet).toBe(true)
  })

  it('合并结果的时间戳比两边都新', () => {
    const remote = makeData({ updatedAt: '2026-12-05T00:00:00.000Z' })
    const local = makeData({ updatedAt: '2026-12-04T00:00:00.000Z' })
    const merged = mergeGameData(remote, local)
    expect(merged.updatedAt >= '2026-12-05T00:00:00.000Z').toBe(true)
  })
})
