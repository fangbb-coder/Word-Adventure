import { describe, expect, it } from 'vitest'
import { countSyllables, syllabifyWord } from './syllabify'
import { fallbackSyllabify } from './syllableText'
import { SYLLABLES } from './syllables'
import { WORDS } from './words'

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

/** 少量常用词的 CMU 发音，用于验证引擎行为 */
const PRONUNCIATIONS: Record<string, string[]> = {
  apple: ['AE1', 'P', 'AH0', 'L'],
  banana: ['B', 'AE0', 'N', 'AE1', 'N', 'AH0'],
  hello: ['HH', 'AH0', 'L', 'OW1'],
  table: ['T', 'EY1', 'B', 'AH0', 'L'],
  little: ['L', 'IH1', 'T', 'AH0', 'L'],
  people: ['P', 'IY1', 'P', 'AH0', 'L'],
  idea: ['AY0', 'D', 'IY1', 'AH0'],
  quiet: ['K', 'W', 'AY1', 'AH0', 'T'],
  teacher: ['T', 'IY1', 'CH', 'ER0'],
  water: ['W', 'AO1', 'T', 'ER0'],
  hospital: ['HH', 'AA1', 'S', 'P', 'IH2', 'T', 'AH0', 'L'],
  basketball: ['B', 'AE1', 'S', 'K', 'AH0', 'T', 'B', 'AO1', 'L'],
  community: ['K', 'AH0', 'M', 'Y', 'UW1', 'N', 'AH0', 'T', 'IY0'],
  together: ['T', 'AH0', 'G', 'EH1', 'DH', 'ER0'],
  firefighter: ['F', 'AY1', 'ER0', 'F', 'AY1', 'T', 'ER0'],
  elephant: ['EH1', 'L', 'AH0', 'F', 'AH0', 'N', 'T'],
}

describe('音节引擎', () => {
  it('音节数按元音音素统计', () => {
    expect(countSyllables(['K', 'AE1', 'T'])).toBe(1)
    expect(countSyllables(['B', 'AE1', 'N', 'AE2', 'N', 'AE0'])).toBe(3)
    expect(countSyllables(['HH', 'EH1', 'L', 'OW0'])).toBe(2)
  })

  it('卷舌元音不单独成音节', () => {
    expect(countSyllables(['F', 'AY1', 'ER0'], 'fire')).toBe(1)
    expect(countSyllables(['AW1', 'ER0'], 'our')).toBe(1)
    expect(countSyllables(['T', 'AY1', 'ER0', 'D'], 'tired')).toBe(1)
    expect(countSyllables(['P', 'L', 'EY1', 'ER0'], 'player')).toBe(2)
    expect(countSyllables(['M', 'AH1', 'DH', 'ER0'], 'mother')).toBe(2)
  })

  it('常用词的音节数与发音一致且可以拼回原词', () => {
    const expected: Record<string, number> = {
      apple: 2, banana: 3, hello: 2, table: 2, little: 2, people: 2, idea: 3, quiet: 2,
      teacher: 2, water: 2, hospital: 3, basketball: 3, community: 4, together: 3,
      firefighter: 3, elephant: 3,
    }
    for (const [word, count] of Object.entries(expected)) {
      const result = syllabifyWord(word, PRONUNCIATIONS[word])
      expect(result, word).not.toBeNull()
      expect(result?.groups.length, word).toBe(count)
      expect(result?.groups.join(''), word).toBe(word)
    }
  })

  it('没有发音资料时按元音组兜底', () => {
    expect(fallbackSyllabify('tomato')).toEqual(['to', 'ma', 'to'])
    expect(fallbackSyllabify('pe')).toEqual(['pe'])
  })
})

describe('音节数据文件', () => {
  it('每个单词的音节片段能拼回原词', () => {
    for (const [word, syllables] of Object.entries(payload.words)) {
      expect(syllables.join(''), word).toBe(word)
    }
  })

  it('覆盖了所有教材里的单词', () => {
    expect(Object.keys(payload.words).length).toBeGreaterThan(2000)
  })

  it('人工校对的音节全部保留', () => {
    for (const entry of WORDS) {
      const groups = SYLLABLES[entry.id]
      const parts = entry.word.split(/\s+/).filter(Boolean)
      expect(parts.length, entry.id).toBe(groups.length)
      for (let index = 0; index < parts.length; index += 1) {
        const stored = payload.words[parts[index].toLowerCase()]
        expect(stored, entry.id + ' / ' + parts[index]).toBeDefined()
        expect(stored, entry.id).toEqual(groups[index].map((item) => item.toLowerCase()))
      }
    }
  })
})
