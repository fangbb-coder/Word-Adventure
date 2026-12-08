import { describe, expect, it } from 'vitest'
import { LEVELS, WORDS } from '../data/words'
import type { GameData } from '../types'
import {
  isLevelUnlocked,
  nextLevelAfter,
  nextLevelToPlay,
  orderedLevels,
  orderedUnits,
  wordsForLevelWithWrong,
} from './course'

type UnlockData = Pick<GameData, 'levelClears' | 'settings'>

/** 内置教材：6 个单元、14 关 */
const UNIT_COUNT = 6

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
    expect(orderedUnits(1, UNIT_COUNT)).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('从 Unit 5 开始并在 6 之后轮回到 1', () => {
    expect(orderedUnits(5, UNIT_COUNT)).toEqual([5, 6, 1, 2, 3, 4])
  })

  it('越界输入被夹到 1-单元总数', () => {
    expect(orderedUnits(0, UNIT_COUNT)).toEqual([1, 2, 3, 4, 5, 6])
    expect(orderedUnits(99, UNIT_COUNT)).toEqual([6, 1, 2, 3, 4, 5])
  })

  it('单元数按教材变化：3 个单元的教材与 20 个单元的教材', () => {
    expect(orderedUnits(1, 3)).toEqual([1, 2, 3])
    expect(orderedUnits(19, 20)).toEqual([19, 20, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18])
  })
})

describe('orderedLevels', () => {
  it('从 Unit 5 开始时先学 9-11，再轮回到 1-8', () => {
    expect(orderedLevels(5, LEVELS, UNIT_COUNT).map((level) => level.id)).toEqual([
      9, 10, 11, 12, 13, 14, 1, 2, 3, 4, 5, 6, 7, 8,
    ])
  })
})

describe('isLevelUnlocked', () => {
  it('起始单元的第一关默认开放，其余锁定', () => {
    expect(isLevelUnlocked(9, makeData(5), LEVELS, UNIT_COUNT)).toBe(true)
    expect(isLevelUnlocked(10, makeData(5), LEVELS, UNIT_COUNT)).toBe(false)
  })

  it('通过轮换顺序中的前一关后解锁下一关', () => {
    expect(isLevelUnlocked(10, makeData(5, [9]), LEVELS, UNIT_COUNT)).toBe(true)
    expect(isLevelUnlocked(11, makeData(5, [9]), LEVELS, UNIT_COUNT)).toBe(false)
    expect(
      isLevelUnlocked(1, makeData(5, [9, 10, 11, 12, 13, 14]), LEVELS, UNIT_COUNT),
    ).toBe(true)
  })
})

describe('nextLevelToPlay', () => {
  it('指向轮换顺序中第一个未通关的关卡', () => {
    expect(nextLevelToPlay(makeData(5), LEVELS, UNIT_COUNT)?.id).toBe(9)
    expect(nextLevelToPlay(makeData(5, [9, 10]), LEVELS, UNIT_COUNT)?.id).toBe(11)
  })

  it('全部通关后回到起始单元第一关', () => {
    const all = orderedLevels(5, LEVELS, UNIT_COUNT).map((level) => level.id)
    expect(nextLevelToPlay(makeData(5, all), LEVELS, UNIT_COUNT)?.id).toBe(9)
  })

  it('教材没有可用关卡时返回 null，由页面降级为空状态', () => {
    expect(nextLevelToPlay(makeData(1), [], UNIT_COUNT)).toBeNull()
  })
})

describe('nextLevelAfter', () => {
  it('从 Unit 5 开始时 Unit 6 最后一关之后是 Unit 1 第一关', () => {
    expect(nextLevelAfter(14, 5, LEVELS, UNIT_COUNT)?.id).toBe(1)
  })

  it('轮换顺序的最后一关没有下一关', () => {
    expect(nextLevelAfter(8, 5, LEVELS, UNIT_COUNT)).toBeNull()
  })
})

describe('wordsForLevelWithWrong', () => {
  it('保留本关全部单词，并追加其他关卡的错词', () => {
    const base = wordsForLevelWithWrong(1, [], WORDS)
    const withWrong = wordsForLevelWithWrong(1, ['cook-verb'], WORDS)
    expect(withWrong).toHaveLength(base.length + 1)
    expect(withWrong.map((word) => word.id)).toContain('cook-verb')
  })

  it('错词已在本关时不重复追加', () => {
    const base = wordsForLevelWithWrong(1, [], WORDS)
    expect(wordsForLevelWithWrong(1, ['pe'], WORDS)).toHaveLength(base.length)
  })

  it('忽略自定义词或已删除的错词 id', () => {
    const base = wordsForLevelWithWrong(1, [], WORDS)
    expect(wordsForLevelWithWrong(1, ['cw-123-0', 'missing'], WORDS)).toHaveLength(base.length)
  })
})


describe('isLevelUnlocked 边界', () => {
  it('未知关卡不算已解锁（findIndex 返回 -1）', () => {
    expect(isLevelUnlocked(999, makeData(1), LEVELS, UNIT_COUNT)).toBe(false)
    expect(isLevelUnlocked(0, makeData(1), LEVELS, UNIT_COUNT)).toBe(false)
  })

  it('关卡列表为空时任何关卡都不解锁', () => {
    expect(isLevelUnlocked(1, makeData(1), [], UNIT_COUNT)).toBe(false)
  })

  it('轮换顺序第一关仍然默认开放', () => {
    expect(isLevelUnlocked(9, makeData(5), LEVELS, UNIT_COUNT)).toBe(true)
  })
})
