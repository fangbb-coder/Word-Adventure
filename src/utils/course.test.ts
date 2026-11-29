import { describe, expect, it } from 'vitest'
import type { GameData } from '../types'
import { isLevelUnlocked, nextLevelAfter, nextLevelToPlay, orderedLevels, orderedUnits, wordsForLevelWithWrong } from './course'

type UnlockData = Pick<GameData, 'levelClears' | 'settings'>

function makeData(startUnit: number, clearedLevels: number[] = []): UnlockData {
  return {
    levelClears: Object.fromEntries(
      clearedLevels.map((id) => [String(id), { stars: 1, bestAccuracy: 1, clearedAt: '2026-01-01' }]),
    ),
    settings: { pin: '1234', sound: true, reduceMotion: false, startUnit, autoSpeak: true },
  }
}

describe('orderedUnits', () => {
  it('默认从 Unit 1 顺序排列', () => {
    expect(orderedUnits(1)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('从 Unit 5 开始并在 6 之后轮回到 1', () => {
    expect(orderedUnits(5)).toEqual([5, 6, 1, 2, 3, 4])
  })

  it('越界输入被夹到 1-6', () => {
    expect(orderedUnits(0)).toEqual([1, 2, 3, 4, 5, 6])
    expect(orderedUnits(99)).toEqual([6, 1, 2, 3, 4, 5])
  })
})

describe('orderedLevels', () => {
  it('从 Unit 5 开始时先学 9-11，再轮回到 1-8', () => {
    expect(orderedLevels(5).map((level) => level.id)).toEqual([9, 10, 11, 12, 13, 14, 1, 2, 3, 4, 5, 6, 7, 8])
  })
})

describe('isLevelUnlocked', () => {
  it('起始单元的第一关默认开放，其余锁定', () => {
    expect(isLevelUnlocked(9, makeData(5))).toBe(true)
    expect(isLevelUnlocked(10, makeData(5))).toBe(false)
  })

  it('通过轮换顺序中的前一关后解锁下一关', () => {
    expect(isLevelUnlocked(10, makeData(5, [9]))).toBe(true)
    expect(isLevelUnlocked(11, makeData(5, [9]))).toBe(false)
    expect(isLevelUnlocked(1, makeData(5, [9, 10, 11, 12, 13, 14]))).toBe(true)
  })
})

describe('nextLevelToPlay', () => {
  it('指向轮换顺序中第一个未通关的关卡', () => {
    expect(nextLevelToPlay(makeData(5)).id).toBe(9)
    expect(nextLevelToPlay(makeData(5, [9, 10])).id).toBe(11)
  })

  it('全部通关后回到起始单元第一关', () => {
    const all = orderedLevels(5).map((level) => level.id)
    expect(nextLevelToPlay(makeData(5, all)).id).toBe(9)
  })
})

describe('nextLevelAfter', () => {
  it('从 Unit 5 开始时 Unit 6 最后一关之后是 Unit 1 第一关', () => {
    expect(nextLevelAfter(14, 5)?.id).toBe(1)
  })

  it('轮换顺序的最后一关没有下一关', () => {
    expect(nextLevelAfter(8, 5)).toBeNull()
  })
})

describe('wordsForLevelWithWrong', () => {
  it('保留本关全部单词，并追加其他关卡的错词', () => {
    const base = wordsForLevelWithWrong(1, [])
    const withWrong = wordsForLevelWithWrong(1, ['cook-verb'])
    expect(withWrong).toHaveLength(base.length + 1)
    expect(withWrong.map((word) => word.id)).toContain('cook-verb')
  })

  it('错词已在本关时不重复追加', () => {
    const base = wordsForLevelWithWrong(1, [])
    expect(wordsForLevelWithWrong(1, ['pe'])).toHaveLength(base.length)
  })

  it('忽略自定义词或已删除的错词 id', () => {
    const base = wordsForLevelWithWrong(1, [])
    expect(wordsForLevelWithWrong(1, ['cw-123-0', 'missing'])).toHaveLength(base.length)
  })
})
