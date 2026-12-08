import { describe, expect, it } from 'vitest'
import { planBookIds } from './textbook-ids.mjs'

const slugOf = (word) => String(word).toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')
const row = (word, meaning, extra = {}) => ({ 英文: word, 中文释义: meaning, 单元标准名: 'unit1', ...extra })
const old = (id, word, meaning, extra = {}) => ({ id, word, meaning, unitKey: 'unit1', ...extra })

function keyedIds(plan) {
  return Object.fromEntries(plan.rows.map((item) => [item.key + '#' + item.occurrence, item.id]))
}

describe('planBookIds', () => {
  it('同词不同义在输入重排后仍复用各自旧 ID', () => {
    const previous = [old('bat', 'bat', '球棒'), old('bat-2', 'bat', '蝙蝠')]
    const entries = [row('bat', '蝙蝠'), row('bat', '球棒')]
    const plan = planBookIds({ entries, previousWords: previous, slugOf })
    expect(plan.ids).toEqual(['bat-2', 'bat'])
    expect(plan.removed).toEqual([])
    expect(plan.added).toEqual([])
  })

  it('新册同词不同义的 ID 不依赖谁先出现', () => {
    const a = [row('bat', '球棒'), row('bat', '蝙蝠')]
    const b = [row('bat', '蝙蝠'), row('bat', '球棒')]
    const planA = planBookIds({ entries: a, previousWords: [], slugOf })
    const planB = planBookIds({ entries: b, previousWords: [], slugOf })
    const byMeaningA = Object.fromEntries(planA.rows.map((item) => [item.meaning, item.id]))
    const byMeaningB = Object.fromEntries(planB.rows.map((item) => [item.meaning, item.id]))
    expect(byMeaningA).toEqual(byMeaningB)
    expect(new Set(Object.values(byMeaningA)).size).toBe(2)
    expect(byMeaningA['球棒']).not.toBe('bat')
  })

  it('释义变更不占用旧 ID，并报告 removed/added 漂移', () => {
    const previous = [old('bat', 'bat', '球棒')]
    const plan = planBookIds({ entries: [row('bat', '蝙蝠')], previousWords: previous, slugOf })
    expect(plan.removed.map((item) => item.id)).toEqual(['bat'])
    expect(plan.added).toHaveLength(1)
    expect(plan.ids[0]).not.toBe('bat')
    expect(plan.ids[0]).toMatch(/^bat-[0-9a-f]{12}$/)
  })

  it('已退役 ID 不会被新释义重新使用', () => {
    const plan = planBookIds({
      entries: [row('bat', '蝙蝠')],
      previousWords: [],
      reservedIds: ['bat'],
      slugOf,
    })
    expect(plan.ids[0]).not.toBe('bat')
  })

  it('完全重复的同键行保留旧 ID，页码优先匹配', () => {
    const previous = [
      old('go-swimming', 'go swimming', '去游泳', { page: '9' }),
      old('go-swimming-2', 'go swimming', '去游泳', { page: '18' }),
    ]
    const entries = [row('go swimming', '去游泳', { 教材页码: '18' }), row('go swimming', '去游泳', { 教材页码: '9' })]
    const plan = planBookIds({ entries, previousWords: previous, slugOf })
    expect(plan.ids).toEqual(['go-swimming-2', 'go-swimming'])
    expect(plan.removed).toEqual([])
    expect(keyedIds(plan)).toBeTruthy()
  })

  it('只有空格和标点差异的释义仍属于同一业务键', () => {
    const previous = [old('arm', 'arm', '手臂；上肢')]
    const plan = planBookIds({ entries: [row('arm', '手臂, 上肢')], previousWords: previous, slugOf })
    expect(plan.ids).toEqual(['arm'])
    expect(plan.removed).toEqual([])
  })
})
