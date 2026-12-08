import { describe, expect, it } from 'vitest'
import type { WordProgress } from '../types'
import { countReviewTargets, isDue, isReviewTarget, sortByReviewUrgency } from './review'

const NOW = new Date('2026-12-06T00:00:00.000Z')

function progress(partial: Partial<WordProgress>): WordProgress {
  return {
    wordId: 'w',
    correctCount: 1,
    incorrectCount: 0,
    lastPracticedAt: '2026-12-01T00:00:00.000Z',
    nextReviewAt: '',
    consecutiveCorrect: 1,
    masteryLevel: 1,
    ...partial,
  }
}

describe('复习口径', () => {
  it('没学过的词不算到期', () => {
    expect(isDue(undefined, NOW)).toBe(false)
    expect(isReviewTarget(undefined, NOW)).toBe(false)
  })

  it('到期时间到了才算到期', () => {
    expect(isDue(progress({ nextReviewAt: '2026-12-05T00:00:00.000Z' }), NOW)).toBe(true)
    expect(isDue(progress({ nextReviewAt: '2026-12-07T00:00:00.000Z' }), NOW)).toBe(false)
  })

  it('只有答错过的到期词才进复习队列', () => {
    expect(
      isReviewTarget(progress({ nextReviewAt: '2026-12-01T00:00:00.000Z', incorrectCount: 1 }), NOW),
    ).toBe(true)
    // 到期但没错过
    expect(
      isReviewTarget(progress({ nextReviewAt: '2026-12-01T00:00:00.000Z', incorrectCount: 0 }), NOW),
    ).toBe(false)
    // 错过但没到期
    expect(
      isReviewTarget(progress({ nextReviewAt: '2026-12-20T00:00:00.000Z', incorrectCount: 3 }), NOW),
    ).toBe(false)
  })

  it('统计复习词数时只算到期且答错的', () => {
    const words = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    const progressMap: Record<string, WordProgress> = {
      a: progress({ wordId: 'a', nextReviewAt: '2026-12-01T00:00:00.000Z', incorrectCount: 1 }),
      b: progress({ wordId: 'b', nextReviewAt: '2026-12-01T00:00:00.000Z', incorrectCount: 0 }),
      c: progress({ wordId: 'c', nextReviewAt: '2026-12-20T00:00:00.000Z', incorrectCount: 2 }),
    }
    expect(countReviewTargets(words, progressMap, NOW)).toBe(1)
  })
})


describe('sortByReviewUrgency', () => {
  it('到期时间早的排在前面', () => {
    const words = [{ id: 'late' }, { id: 'early' }]
    const progressMap: Record<string, WordProgress> = {
      late: progress({ wordId: 'late', nextReviewAt: '2026-12-10T00:00:00.000Z', incorrectCount: 5 }),
      early: progress({ wordId: 'early', nextReviewAt: '2026-12-01T00:00:00.000Z', incorrectCount: 1 }),
    }
    expect(sortByReviewUrgency(words, progressMap).map((word) => word.id)).toEqual(['early', 'late'])
  })

  it('都没有到期时间时按错误次数排序（不能返回 NaN）', () => {
    const words = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    const progressMap: Record<string, WordProgress> = {
      a: progress({ wordId: 'a', nextReviewAt: '', incorrectCount: 1 }),
      b: progress({ wordId: 'b', nextReviewAt: '', incorrectCount: 3 }),
      c: progress({ wordId: 'c', nextReviewAt: '', incorrectCount: 2 }),
    }
    const sorted = sortByReviewUrgency(words, progressMap)
    expect(sorted.map((word) => word.id)).toEqual(['b', 'c', 'a'])
  })

  it('到期时间相同时按错误次数排序', () => {
    const words = [{ id: 'a' }, { id: 'b' }]
    const progressMap: Record<string, WordProgress> = {
      a: progress({ wordId: 'a', nextReviewAt: '2026-12-01T00:00:00.000Z', incorrectCount: 1 }),
      b: progress({ wordId: 'b', nextReviewAt: '2026-12-01T00:00:00.000Z', incorrectCount: 4 }),
    }
    expect(sortByReviewUrgency(words, progressMap).map((word) => word.id)).toEqual(['b', 'a'])
  })

  it('非法到期时间不会让排序变成 NaN', () => {
    const words = [{ id: 'a' }, { id: 'b' }]
    const progressMap: Record<string, WordProgress> = {
      a: progress({ wordId: 'a', nextReviewAt: 'not-a-date', incorrectCount: 1 }),
      b: progress({ wordId: 'b', nextReviewAt: 'not-a-date', incorrectCount: 2 }),
    }
    const sorted = sortByReviewUrgency(words, progressMap)
    expect(sorted.map((word) => word.id)).toEqual(['b', 'a'])
  })
})
