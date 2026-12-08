import { describe, expect, it, vi } from 'vitest'
import { loadSyllables, syllableGroupsFor } from './syllables'

const table = {
  apple: ['ap', 'ple'],
  look: ['look'],
  after: ['af', 'ter'],
  chinese: ['chi', 'nese'],
  pe: ['p', 'e'],
  't-shirt': ['t-shirt'],
  well: ['well'],
  known: ['known'],
}

describe('音节分组', () => {
  it('单词按音节拆分', () => {
    expect(syllableGroupsFor('apple', table)).toEqual([['ap', 'ple']])
  })

  it('短语按单词分组', () => {
    expect(syllableGroupsFor('look after', table)).toEqual([['look'], ['af', 'ter']])
  })

  it('恢复原始大小写', () => {
    expect(syllableGroupsFor('Chinese', table)).toEqual([['Chi', 'nese']])
    expect(syllableGroupsFor('PE', table)).toEqual([['P', 'E']])
    expect(syllableGroupsFor('apple', table)).toEqual([['ap', 'ple']])
  })

  it('含注释的词条整体一组', () => {
    expect(syllableGroupsFor('maths (=mathematics, math)', table)).toEqual([['maths (=mathematics, math)']])
    expect(syllableGroupsFor('Good night, kids!', table)).toEqual([['Good night, kids!']])
  })

  it('连字符单词拆成两段', () => {
    expect(syllableGroupsFor('well-known', table)).toEqual([['well-'], ['known']])
  })

  it('表里有整词时优先用整词', () => {
    expect(syllableGroupsFor('T-shirt', table)).toEqual([['T-shirt']])
  })

  it('查不到时按元音组兜底', () => {
    expect(syllableGroupsFor('tomato', {})).toEqual([['to', 'ma', 'to']])
  })

  it('空文本返回空分组', () => {
    expect(syllableGroupsFor('   ', table)).toEqual([])
  })
})


describe('弯撇号与加载重试', () => {
  it('弯撇号词条走正常音节表，不再整体回退', () => {
    const curly = { "don't": ['don', "'t"] }
    // 输出保留原词的弯撇号写法
    expect(syllableGroupsFor('don’t', curly)).toEqual([['don', '’t']])
  })

  it('直撇号词条不受影响', () => {
    const table = { "don't": ['don', "'t"] }
    expect(syllableGroupsFor("don't", table)).toEqual([['don', "'t"]])
  })

  it('弯撇号词条查不到时按元音组兜底，而不是整段原样返回', () => {
    const groups = syllableGroupsFor('rock’n’roll', {})
    expect(groups).toHaveLength(1)
    // 兜底按元音核切分；关键是走的是兜底算法而不是整段原样回退，且撇号写法保持不变
    expect(groups[0]).toEqual(['ro', 'ck’n’roll'])
    expect(groups[0].join('')).toBe('rock’n’roll')
  })

  it('含注释的文本仍然整体一组', () => {
    expect(syllableGroupsFor('maths (=mathematics, math)', {})).toEqual([
      ['maths (=mathematics, math)'],
    ])
  })

  it('加载失败后可以重试，成功结果只加载一次', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    try {
      fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })
      const failed = await loadSyllables()
      expect(Object.keys(failed)).toHaveLength(0)

      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ words: { apple: ['ap', 'ple'] } }),
      })
      const retried = await loadSyllables()
      expect(retried.apple).toEqual(['ap', 'ple'])
      expect(fetchMock).toHaveBeenCalledTimes(2)

      const cached = await loadSyllables()
      expect(cached.apple).toEqual(['ap', 'ple'])
      expect(fetchMock).toHaveBeenCalledTimes(2)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
