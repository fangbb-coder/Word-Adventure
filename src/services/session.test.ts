import { describe, expect, it } from 'vitest'
import { WORDS } from '../data/words'
import type { GameData, WordProgress } from '../types'
import { buildSessionPlan, isLevelCompleted, SESSION_SIZE } from './session'

type Progress = GameData['wordProgress']

/** 测试用的固定「现在」，保证到期判断稳定 */
const NOW = new Date('2026-12-06T00:00:00.000Z')
/** 已到期（早于 NOW） */
const DUE = '2026-12-01T00:00:00.000Z'
/** 未到期（晚于 NOW） */
const NOT_DUE = '2026-12-20T00:00:00.000Z'

interface Fixture {
  ids: string[]
  /** 错过的词：既到期又答错过，才是复习词 */
  wrong?: string[]
  /** 学过但没到期（或没错过）的词 */
  learned?: string[]
}

function make({ ids, wrong = [], learned = [] }: Fixture): Pick<GameData, 'wordProgress'> {
  const wordProgress: Progress = {}
  for (const id of ids) {
    const isWrong = wrong.includes(id)
    const entry: WordProgress = {
      wordId: id,
      correctCount: isWrong ? 1 : 3,
      incorrectCount: isWrong ? 2 : 0,
      lastPracticedAt: '2026-12-01T00:00:00.000Z',
      nextReviewAt: isWrong || learned.includes(id) ? DUE : NOT_DUE,
      consecutiveCorrect: isWrong ? 0 : 3,
      masteryLevel: isWrong ? 0 : 2,
    }
    wordProgress[id] = entry
  }
  return { wordProgress }
}

/** 某关的词条 id 列表 */
function levelIds(levelId: number): string[] {
  return WORDS.filter((word) => word.levelId === levelId).map((word) => word.id)
}

describe('buildSessionPlan', () => {
  it('首关没有旧词时给 8 个新词', () => {
    const plan = buildSessionPlan(1, make({ ids: [] }), WORDS, NOW)
    expect(plan.words).toHaveLength(SESSION_SIZE)
    expect(new Set(plan.words.map((word) => word.id)).size).toBe(SESSION_SIZE)
    expect(plan.newWords).toHaveLength(SESSION_SIZE)
    expect(plan.reviewWords).toHaveLength(0)
  })

  it('到期且答错的词进复习计划，并排在最前面', () => {
    const level1 = levelIds(1)
    const wrongIds = level1.slice(0, 6)
    const plan = buildSessionPlan(2, make({ ids: level1, wrong: wrongIds }), WORDS, NOW)
    expect(plan.reviewWords).toHaveLength(4)
    // 复习词排在练习顺序的前面（先复习再学新词）
    expect(plan.words.slice(0, 4).map((word) => word.id)).toEqual(
      expect.arrayContaining(wrongIds.slice(0, 4)),
    )
    expect(plan.words.slice(0, 4).every((word) => wrongIds.includes(word.id))).toBe(true)
  })

  it('错得最多的词排在复习队列最前面', () => {
    const level1 = levelIds(1)
    const wrongIds = level1.slice(0, 6)
    const plan = buildSessionPlan(2, make({ ids: level1, wrong: wrongIds }), WORDS, NOW)
    const reviewIds = plan.reviewWords.map((word) => word.id)
    expect(reviewIds).toHaveLength(4)
    expect(reviewIds).toContain(wrongIds[0])
  })

  it('没到期的错词不进复习计划，只作为巩固词', () => {
    const level1 = levelIds(1)
    const level2 = levelIds(2)
    // 这批词答错过但还没到期
    const wordProgress: Progress = {}
    for (const id of [...level1, ...level2]) {
      wordProgress[id] = {
        wordId: id,
        correctCount: 1,
        incorrectCount: 2,
        lastPracticedAt: '2026-12-05T00:00:00.000Z',
        nextReviewAt: NOT_DUE,
        consecutiveCorrect: 0,
        masteryLevel: 0,
      }
    }
    const plan = buildSessionPlan(2, { wordProgress }, WORDS, NOW)
    expect(plan.reviewWords).toHaveLength(0)
    // 没到期的词只用来补足题量，不计入复习数
    expect(plan.extraWords.length).toBeGreaterThan(0)
    expect(plan.extraWords.every((word) => word.levelId < 2)).toBe(true)
  })

  it('到期但没错过的词不进复习计划', () => {
    const level1 = levelIds(1)
    const plan = buildSessionPlan(2, make({ ids: level1, learned: level1 }), WORDS, NOW)
    expect(plan.reviewWords).toHaveLength(0)
  })

  it('复习词不足时用新词补足，题量仍是 8', () => {
    const level1 = levelIds(1)
    const plan = buildSessionPlan(2, make({ ids: level1, wrong: level1.slice(0, 2) }), WORDS, NOW)
    expect(plan.reviewWords).toHaveLength(2)
    expect(plan.words).toHaveLength(SESSION_SIZE)
    expect(plan.newWords.length + plan.reviewWords.length + plan.extraWords.length).toBe(
      SESSION_SIZE,
    )
  })

  it('不重复使用同一单词', () => {
    const level1 = levelIds(1)
    const plan = buildSessionPlan(2, make({ ids: level1, wrong: [level1[0]] }), WORDS, NOW)
    expect(new Set(plan.words.map((word) => word.id)).size).toBe(plan.words.length)
  })

  it('本关已学完时仍能给出练习词', () => {
    const level1 = levelIds(1)
    const level2 = levelIds(2)
    const plan = buildSessionPlan(2, make({ ids: [...level1, ...level2] }), WORDS, NOW)
    expect(plan.newWords).toHaveLength(0)
    expect(plan.words.length).toBeGreaterThan(0)
    expect(plan.words.length).toBeLessThanOrEqual(SESSION_SIZE)
  })
})

describe('isLevelCompleted', () => {
  it('本关所有词都有学习记录才算完成', () => {
    const level1 = levelIds(1)
    expect(isLevelCompleted(1, make({ ids: level1.slice(0, -1) }), WORDS)).toBe(false)
    expect(isLevelCompleted(1, make({ ids: level1 }), WORDS)).toBe(true)
  })
})
