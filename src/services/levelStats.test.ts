import { describe, expect, it } from 'vitest'
import {
  applyMeaning,
  applySpell,
  createOutcomes,
  isWordMastered,
  summarize,
} from './levelStats'

describe('关卡结算口径', () => {
  it('意思题和拼写题都答对才算这个词对', () => {
    const outcomes = createOutcomes()
    applyMeaning(outcomes, ['a', 'b'], [])
    applySpell(outcomes, ['a', 'b'], ['b'])
    expect(isWordMastered(outcomes, 'a')).toBe(true)
    expect(isWordMastered(outcomes, 'b')).toBe(false)
    expect(summarize(outcomes, ['a', 'b'])).toEqual({ correct: 1, total: 2 })
  })

  it('意思题答错、拼写题答对也算这个词没掌握', () => {
    const outcomes = createOutcomes()
    applyMeaning(outcomes, ['a'], ['a'])
    applySpell(outcomes, ['a'], [])
    expect(isWordMastered(outcomes, 'a')).toBe(false)
    expect(summarize(outcomes, ['a'])).toEqual({ correct: 0, total: 1 })
  })

  it('每个词只算一次：意思题对 + 拼写题对 = 1 次正确', () => {
    const outcomes = createOutcomes()
    applyMeaning(outcomes, ['a'], [])
    applySpell(outcomes, ['a'], [])
    const stats = summarize(outcomes, ['a'])
    expect(stats.correct).toBe(1)
    expect(stats.total).toBe(1)
  })

  it('错词回炉答对只把这个词改成对，不重复计分', () => {
    const outcomes = createOutcomes()
    applyMeaning(outcomes, ['a'], ['a'])
    applySpell(outcomes, ['a'], ['a'])
    expect(summarize(outcomes, ['a'])).toEqual({ correct: 0, total: 1 })
    // 回炉：意思题和拼写题都答对了
    applyMeaning(outcomes, ['a'], [])
    applySpell(outcomes, ['a'], [])
    expect(summarize(outcomes, ['a'])).toEqual({ correct: 1, total: 1 })
  })

  it('回炉又答错不会把已经答对的状态改回去', () => {
    const outcomes = createOutcomes()
    applyMeaning(outcomes, ['a'], [])
    applySpell(outcomes, ['a'], ['a'])
    // 回炉拼写仍然失败：拼写项保持没掌握
    applySpell(outcomes, ['a'], ['a'])
    expect(isWordMastered(outcomes, 'a')).toBe(false)
  })

  it('拼写重试后改对算拼写成功（不计入 failedIds）', () => {
    const outcomes = createOutcomes()
    applyMeaning(outcomes, ['a'], [])
    // 重试后改对：failedIds 里没有它
    applySpell(outcomes, ['a'], [])
    expect(isWordMastered(outcomes, 'a')).toBe(true)
  })
})
