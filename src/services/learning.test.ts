import { describe, expect, it } from 'vitest'
import { emptyProgress, nextAfterCorrect, nextAfterIncorrect, orderForPractice } from './learning'

const day = 24 * 60 * 60 * 1000

describe('nextAfterCorrect', () => {
  const now = new Date('2026-09-01T08:00:00.000Z')

  it('首次答对安排 1 天后复习', () => {
    const result = nextAfterCorrect('doctor', undefined, now)
    expect(result.consecutiveCorrect).toBe(1)
    expect(result.correctCount).toBe(1)
    expect(result.masteryLevel).toBe(1)
    expect(new Date(result.nextReviewAt).getTime() - now.getTime()).toBe(day)
  })

  it('连续答对 2 次安排 3 天后复习', () => {
    const first = nextAfterCorrect('doctor', undefined, now)
    const second = nextAfterCorrect('doctor', first, now)
    expect(second.consecutiveCorrect).toBe(2)
    expect(second.masteryLevel).toBe(2)
    expect(new Date(second.nextReviewAt).getTime() - now.getTime()).toBe(3 * day)
  })

  it('连续答对 5 次及以上封顶 30 天', () => {
    let progress = emptyProgress('word', now)
    for (let i = 0; i < 6; i += 1) progress = nextAfterCorrect('word', progress, now)
    expect(progress.masteryLevel).toBe(4)
    expect(new Date(progress.nextReviewAt).getTime() - now.getTime()).toBe(30 * day)
  })

  it('首次学习也保留词条 id（家长中心"高频错词"靠它查词条）', () => {
    expect(nextAfterCorrect('doctor', undefined, now).wordId).toBe('doctor')
    expect(nextAfterIncorrect('doctor', undefined, now).wordId).toBe('doctor')
  })

  it('旧数据里为空的 wordId 会被补齐', () => {
    const legacy = { ...emptyProgress('', now) }
    expect(nextAfterCorrect('doctor', legacy, now).wordId).toBe('doctor')
    expect(nextAfterIncorrect('doctor', legacy, now).wordId).toBe('doctor')
  })
})

describe('nextAfterIncorrect', () => {
  const now = new Date('2026-09-01T08:00:00.000Z')

  it('连续答对清零、掌握度回退、10 分钟后可复习', () => {
    let progress = emptyProgress('word', now)
    progress = nextAfterCorrect('word', progress, now)
    progress = nextAfterCorrect('word', progress, now)
    const wrong = nextAfterIncorrect('word', progress, now)
    expect(wrong.consecutiveCorrect).toBe(0)
    expect(wrong.masteryLevel).toBe(1)
    expect(wrong.incorrectCount).toBe(1)
    expect(new Date(wrong.nextReviewAt).getTime() - now.getTime()).toBe(10 * 60 * 1000)
  })

  it('掌握度不会低于 0', () => {
    const wrong = nextAfterIncorrect('doctor', undefined, now)
    expect(wrong.masteryLevel).toBe(0)
  })
})

describe('orderForPractice', () => {
  const now = new Date('2026-09-10T08:00:00.000Z')

  it('到期的旧词排在未到期词之前', () => {
    const words = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    const progress = {
      a: { ...emptyProgress('a', now), nextReviewAt: '2030-01-01T00:00:00.000Z' },
      b: { ...emptyProgress('b', now), nextReviewAt: '2020-01-01T00:00:00.000Z' },
    }
    const ordered = orderForPractice(words, progress, now).map((word) => word.id)
    expect(ordered.indexOf('b')).toBeLessThan(ordered.indexOf('a'))
    expect(ordered.indexOf('c')).toBeLessThan(ordered.indexOf('a'))
  })
})
