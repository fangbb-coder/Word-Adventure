import { describe, expect, it } from 'vitest'
import type { WordProgress } from '../types'
import { countReviewTargets, isDue, isReviewTarget } from './review'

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
