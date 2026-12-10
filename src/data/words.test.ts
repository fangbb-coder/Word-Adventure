import { describe, expect, it } from 'vitest'
import { LEVELS, UNIT_TITLES, WORDS, wordsOfLevel } from './words'
import { SYLLABLES } from './syllables'
import { isAnswerCorrect } from '../utils/spelling'

/** 预生成资源清单：发音 mp3 与插画 webp（插画分 words 与 words-gen 两个目录） */
const audioAssets = import.meta.glob('/public/assets/audio/*.mp3')
const petAudioAssets = import.meta.glob('/public/assets/audio/pet/*.mp3')
const imageAssets = {
  ...import.meta.glob('/public/assets/words/*.webp'),
  ...import.meta.glob('/public/assets/words-gen/*.webp'),
}

const audioIds = new Set(
  [...Object.keys(audioAssets), ...Object.keys(petAudioAssets)].map((path) =>
    path.split('/').pop()!.replace(/\.mp3$/, ''),
  ),
)
const imageFiles = new Set(Object.keys(imageAssets).map((path) => path.replace(/^\/public/, '')))

describe('词库完整性', () => {
  it('词条 id 唯一', () => {
    const ids = WORDS.map((word) => word.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('每个词条都归属已存在的关卡，且单元与关卡一致', () => {
    for (const word of WORDS) {
      const level = LEVELS.find((item) => item.id === word.levelId)
      expect(level, `${word.id} 指向不存在的关卡 ${word.levelId}`).toBeDefined()
      expect(level?.unit).toBe(word.unit)
      expect(UNIT_TITLES[word.unit]).toBeDefined()
    }
  })

  it('每个关卡都有单词', () => {
    for (const level of LEVELS) {
      expect(wordsOfLevel(level.id).length, `关卡 ${level.id} 没有单词`).toBeGreaterThan(0)
    }
  })

  it('每个词条都有预生成发音', () => {
    for (const word of WORDS) {
      expect(audioIds.has(word.id), `${word.id} 缺少发音`).toBe(true)
    }
  })

  it('引用了插画的词条都有对应图片', () => {
    for (const word of WORDS) {
      if (!word.image) continue
      expect(imageFiles.has(word.image), `${word.id} 缺少插画 ${word.image}`).toBe(true)
    }
  })

  it('每个词条都有音节拆分，且拼回原词', () => {
    for (const word of WORDS) {
      const groups = SYLLABLES[word.id]
      expect(groups, `${word.id} 缺少音节`).toBeDefined()
      const joined = groups!.map((group) => group.join('')).join(' ')
      expect(joined, `${word.id} 音节拼不回原词`).toBe(word.word)
    }
  })

  it('释义互不重复（意思选择题靠释义去重）', () => {
    const meanings = WORDS.map((word) => word.meaning)
    expect(new Set(meanings).size).toBe(meanings.length)
  })

  it('可接受的其它拼写都能被判为正确（如英式/美式拼写）', () => {
    for (const word of WORDS) {
      for (const accepted of word.acceptedAnswers ?? []) {
        expect(accepted.trim().length, `${word.id} 的可接受拼写为空`).toBeGreaterThan(0)
        expect(
          isAnswerCorrect(accepted, word.word, word.acceptedAnswers),
          `${word.id} 的可接受拼写 ${accepted} 判为错误`,
        ).toBe(true)
      }
    }
  })
})
