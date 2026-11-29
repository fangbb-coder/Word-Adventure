import { describe, expect, it } from 'vitest'
import { SYLLABLES } from '../data/syllables'
import { WORDS } from '../data/words'

describe('音节数据', () => {
  it('每个内置词条都有音节拆分', () => {
    for (const word of WORDS) {
      expect(SYLLABLES[word.id], word.id).toBeDefined()
    }
  })

  it('音节拼接后与单词一致', () => {
    for (const word of WORDS) {
      const joined = SYLLABLES[word.id].flat().join('').replace(/\s/g, '')
      expect(joined.toLowerCase(), word.id).toBe(word.word.replace(/\s/g, '').toLowerCase())
    }
  })

  it('长单词拆成多个音节', () => {
    expect(SYLLABLES.basketball).toEqual([['bas', 'ket', 'ball']])
    expect(SYLLABLES.playground).toEqual([['play', 'ground']])
    expect(SYLLABLES['office-worker']).toEqual([['of', 'fice'], ['work', 'er']])
  })
})
