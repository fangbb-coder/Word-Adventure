import { describe, expect, it } from 'vitest'
import { wordsOfLevel } from '../data/words'
import type { GameData, WordProgress } from '../types'
import { buildSessionPlan, isLevelCompleted, SESSION_SIZE } from './session'

type Progress = GameData['wordProgress']

interface Fixture {
  ids: string[]
  wrongBook?: string[]
  lastPracticedAt?: Record<string, string>
  nextReviewAt?: Record<string, string>
  incorrectCount?: Record<string, number>
}

function make({ ids, wrongBook = [], lastPracticedAt = {}, nextReviewAt = {}, incorrectCount = {} }: Fixture) {
  const wordProgress: Progress = {}
  for (const id of ids) {
    const entry: WordProgress = {
      wordId: id,
      correctCount: 2,
      incorrectCount: incorrectCount[id] ?? 0,
      lastPracticedAt: lastPracticedAt[id] ?? '2026-01-01T00:00:00.000Z',
      nextReviewAt: nextReviewAt[id] ?? '2026-02-01T00:00:00.000Z',
      consecutiveCorrect: 2,
      masteryLevel: 1,
    }
    wordProgress[id] = entry
  }
  return { wordProgress, wrongBook }
}

describe('buildSessionPlan', () => {
  it('首关没有旧词时给 8 个新词', () => {
    const plan = buildSessionPlan(1, make({ ids: [] }))
    expect(plan.words).toHaveLength(SESSION_SIZE)
    expect(new Set(plan.words.map((word) => word.id)).size).toBe(SESSION_SIZE)
    expect(plan.newWords).toHaveLength(4)
    expect(plan.reviewWords).toHaveLength(0)
  })

  it('优先 4 个新词 + 4 个前面关卡的复习词', () => {
    const level1 = wordsOfLevel(1).map((word) => word.id)
    const plan = buildSessionPlan(2, make({ ids: level1 }))
    expect(plan.newWords).toHaveLength(4)
    expect(plan.reviewWords).toHaveLength(4)
    expect(plan.words).toHaveLength(SESSION_SIZE)
    expect(plan.reviewWords.every((word) => word.levelId < 2)).toBe(true)
    expect(plan.newWords.every((word) => word.levelId === 2)).toBe(true)
  })

  it('复习词中错词优先于做对的词', () => {
    const level1 = wordsOfLevel(1).map((word) => word.id)
    const wrongIds = [level1[0], level1[1]]
    const plan = buildSessionPlan(
      2,
      make({ ids: level1, wrongBook: wrongIds, incorrectCount: { [wrongIds[0]]: 3 } }),
    )
    expect(plan.reviewWords).toHaveLength(4)
    // 前两个复习词是错词本中的词，错误次数多的排最前
    expect(plan.reviewWords.map((word) => word.id)).toContain(wrongIds[0])
    expect(
      plan.reviewWords.slice(0, wrongIds.length).every((word) => wrongIds.includes(word.id)),
    ).toBe(true)
  })

  it('错词超过 4 个时取复习时间最早、错得最多的 4 个', () => {
    const level1 = wordsOfLevel(1).map((word) => word.id)
    const wrongIds = level1.slice(0, 6)
    const plan = buildSessionPlan(
      2,
      make({
        ids: level1,
        wrongBook: wrongIds,
        incorrectCount: { [wrongIds[5]]: 5 },
      }),
    )
    const reviewIds = plan.reviewWords.map((word) => word.id)
    expect(reviewIds).toHaveLength(4)
    // 错得最多的词一定入选
    expect(reviewIds).toContain(wrongIds[5])
  })

  it('做对的补足按"最久没复习"排序，多轮覆盖前面所有单词', () => {
    const level1 = wordsOfLevel(1).map((word) => word.id)
    const oldest = level1[0]
    const plan = buildSessionPlan(
      2,
      make({
        ids: level1,
        lastPracticedAt: Object.fromEntries(
          level1.map((id) => [id, id === oldest ? '2025-01-01T00:00:00.000Z' : '2026-06-01T00:00:00.000Z']),
        ),
      }),
    )
    expect(plan.reviewWords[0]?.id).toBe(oldest)
  })

  it('不重复使用同一单词', () => {
    const level1 = wordsOfLevel(1).map((word) => word.id)
    const plan = buildSessionPlan(2, make({ ids: level1, wrongBook: [level1[0]] }))
    expect(new Set(plan.words.map((word) => word.id)).size).toBe(plan.words.length)
  })

  it('本关已学完时给出复习词', () => {
    const level1 = wordsOfLevel(1).map((word) => word.id)
    const level2 = wordsOfLevel(2).map((word) => word.id)
    const plan = buildSessionPlan(2, make({ ids: [...level1, ...level2] }))
    expect(plan.newWords).toHaveLength(0)
    expect(plan.words.length).toBeGreaterThan(0)
    expect(plan.words.length).toBeLessThanOrEqual(SESSION_SIZE)
  })
})

describe('isLevelCompleted', () => {
  it('本关所有词都有学习记录才算完成', () => {
    const level1 = wordsOfLevel(1)
    expect(isLevelCompleted(1, make({ ids: level1.slice(0, -1).map((word) => word.id) }))).toBe(false)
    expect(isLevelCompleted(1, make({ ids: level1.map((word) => word.id) }))).toBe(true)
  })
})
