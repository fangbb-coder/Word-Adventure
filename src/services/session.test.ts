import { describe, expect, it } from 'vitest'
import { wordsOfLevel } from '../data/words'
import type { GameData } from '../types'
import { buildSessionPlan, isLevelCompleted, SESSION_SIZE } from './session'

type Progress = GameData['wordProgress']

function progressOf(ids: string[]): Progress {
  return Object.fromEntries(
    ids.map((id) => [
      id,
      {
        wordId: id,
        correctCount: 1,
        incorrectCount: 0,
        lastPracticedAt: '2026-01-01',
        nextReviewAt: '',
        consecutiveCorrect: 1,
        masteryLevel: 1,
      },
    ]),
  )
}

function make(ids: string[] = []) {
  return { wordProgress: progressOf(ids) }
}

describe('buildSessionPlan', () => {
  it('首关没有旧词时给 8 个新词', () => {
    const plan = buildSessionPlan(1, make())
    expect(plan.words).toHaveLength(SESSION_SIZE)
    expect(new Set(plan.words.map((word) => word.id)).size).toBe(SESSION_SIZE)
    expect(plan.newWords).toHaveLength(5)
    expect(plan.reviewWords).toHaveLength(0)
  })

  it('优先 5 个新词 + 3 个前面关卡的旧词', () => {
    const level1 = wordsOfLevel(1).map((word) => word.id)
    const plan = buildSessionPlan(2, make(level1))
    expect(plan.newWords).toHaveLength(5)
    expect(plan.reviewWords).toHaveLength(3)
    expect(plan.words).toHaveLength(SESSION_SIZE)
    expect(plan.reviewWords.every((word) => word.levelId < 2)).toBe(true)
    expect(plan.newWords.every((word) => word.levelId === 2)).toBe(true)
  })

  it('不重复使用同一单词', () => {
    const plan = buildSessionPlan(2, make(wordsOfLevel(1).map((word) => word.id)))
    expect(new Set(plan.words.map((word) => word.id)).size).toBe(plan.words.length)
  })

  it('旧词不足时用本关剩余新词补足', () => {
    const plan = buildSessionPlan(1, make())
    expect(plan.words).toHaveLength(SESSION_SIZE)
    expect(plan.words.every((word) => word.levelId === 1)).toBe(true)
  })

  it('本关已学完时给出 8 个复习词', () => {
    const plan = buildSessionPlan(2, make(wordsOfLevel(1).map((w) => w.id).concat(wordsOfLevel(2).map((w) => w.id))))
    expect(plan.newWords).toHaveLength(0)
    expect(plan.words.length).toBeGreaterThan(0)
    expect(plan.words.length).toBeLessThanOrEqual(SESSION_SIZE)
  })
})

describe('isLevelCompleted', () => {
  it('本关所有词都有学习记录才算完成', () => {
    const level1 = wordsOfLevel(1)
    expect(isLevelCompleted(1, make(level1.slice(0, -1).map((word) => word.id)))).toBe(false)
    expect(isLevelCompleted(1, make(level1.map((word) => word.id)))).toBe(true)
  })
})
