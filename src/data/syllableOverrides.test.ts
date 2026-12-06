import { describe, expect, it } from 'vitest'
import { WORD_SYLLABLE_OVERRIDES } from './syllableOverrides'

/** 生成的音节表（由 scripts/build-syllables.mjs 产出） */
const syllableFiles = import.meta.glob('/public/data/syllables.json', {
  eager: true,
  query: '?raw',
  import: 'default',
})
const payload = JSON.parse(Object.values(syllableFiles)[0] as string) as {
  version: number
  words: Record<string, string[]>
}

describe('单词级人工校验覆盖表', () => {
  it('表非空，键都是纯小写单词', () => {
    const keys = Object.keys(WORD_SYLLABLE_OVERRIDES)
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) expect(key).toMatch(/^[a-z]+$/)
  })

  it('每个覆盖词的音节拼回去等于原词', () => {
    for (const [word, syllables] of Object.entries(WORD_SYLLABLE_OVERRIDES)) {
      expect(syllables.join('')).toBe(word)
      expect(syllables.length).toBeGreaterThan(0)
    }
  })

  it('产物表采用了覆盖值（覆盖优先于引擎结果）', () => {
    for (const [word, syllables] of Object.entries(WORD_SYLLABLE_OVERRIDES)) {
      expect(payload.words[word]).toEqual(syllables)
    }
  })

  it('产物表里每个词的音节拼回去都等于原词', () => {
    for (const [word, syllables] of Object.entries(payload.words)) {
      expect(syllables.join('')).toBe(word)
    }
  })
})
