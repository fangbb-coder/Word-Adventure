import { describe, expect, it } from 'vitest'
import { syllableGroupsFor } from './syllables'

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
