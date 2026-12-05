import { describe, expect, it } from 'vitest'
import {
  buildLetterTiles,
  composeAnswer,
  fillableCount,
  fixedSlots,
  initialFilled,
  isAnswerCorrect,
  isLetterChar,
  lettersOf,
  normalizeAnswer,
  questionTypeFor,
  slotLayout,
} from './spelling'

describe('normalizeAnswer', () => {
  it('去除首尾空格、压缩中间空格并转小写', () => {
    expect(normalizeAnswer('  Office   Worker ')).toBe('office worker')
  })
})

describe('isAnswerCorrect', () => {
  it('大小写不敏感', () => {
    expect(isAnswerCorrect('Doctor', 'doctor')).toBe(true)
    expect(isAnswerCorrect('DOCTOR', 'doctor')).toBe(true)
  })

  it('首尾空格不影响判定', () => {
    expect(isAnswerCorrect('  nurse  ', 'nurse')).toBe(true)
  })

  it('字母顺序必须严格一致', () => {
    expect(isAnswerCorrect('doctro', 'doctor')).toBe(false)
  })

  it('空输入判错', () => {
    expect(isAnswerCorrect('   ', 'doctor')).toBe(false)
  })

  it('支持显式配置的变体答案', () => {
    expect(isAnswerCorrect('favorite', 'favourite', ['favorite'])).toBe(true)
  })
})

describe('lettersOf', () => {
  it('重复字母各自独立', () => {
    expect(lettersOf('apple')).toEqual(['a', 'p', 'p', 'l', 'e'])
  })

  it('短语去掉空格', () => {
    expect(lettersOf('bus stop')).toHaveLength(7)
  })
})

describe('slotLayout / composeAnswer', () => {
  it('短语按空格分组', () => {
    const layout = slotLayout('office worker')
    expect(layout).toEqual([
      { text: 'office', start: 0, length: 6 },
      { text: 'worker', start: 6, length: 6 },
    ])
  })

  it('按槽位还原带空格的答案', () => {
    const layout = slotLayout('bus stop')
    const filled = 'busstop'.split('')
    expect(composeAnswer(layout, filled)).toBe('bus stop')
  })

  it('空槽位不会抛错，判定前会统一 trim', () => {
    const layout = slotLayout('bus stop')
    // 未填完时尾部保留空单词，isAnswerCorrect 内部会 trim，且 UI 只在填满时判定
    expect(composeAnswer(layout, ['b', 'u', 's', null, null, null, null])).toBe('bus ')
    expect(isAnswerCorrect(composeAnswer(layout, ['b', 'u', 's', null, null, null, null]), 'bus stop')).toBe(false)
  })
})

describe('buildLetterTiles', () => {
  it('包含答案的全部字母并追加干扰字母', () => {
    const tiles = buildLetterTiles('apple', 2, () => 0.5)
    const chars = tiles.map((tile) => tile.char)
    expect(tiles).toHaveLength(7)
    expect(chars.filter((char) => char === 'p')).toHaveLength(2)
    expect(tiles.filter((tile) => tile.origin === 'answer')).toHaveLength(5)
    expect(tiles.filter((tile) => tile.origin === 'decoy')).toHaveLength(2)
  })

  it('每个字母卡 id 唯一', () => {
    const tiles = buildLetterTiles('basketball', 3, () => 0.25)
    const ids = new Set(tiles.map((tile) => tile.id))
    expect(ids.size).toBe(tiles.length)
  })
})

describe('isLetterChar / 固定字符槽', () => {
  it('只有字母算可填写字符', () => {
    expect(isLetterChar('a')).toBe(true)
    expect(isLetterChar('Z')).toBe(true)
    expect(isLetterChar('-')).toBe(false)
    expect(isLetterChar(' ')).toBe(false)
  })

  it('连字符预填为固定槽位，字母留空', () => {
    expect(fixedSlots('T-shirt')).toEqual([false, true, false, false, false, false, false])
    expect(initialFilled('T-shirt')).toEqual([null, '-', null, null, null, null, null])
  })

  it('可填字母数量不计固定符号', () => {
    expect(fillableCount('T-shirt')).toBe(6)
    expect(fillableCount('PE')).toBe(2)
  })

  it('字母池不包含连字符', () => {
    const tiles = buildLetterTiles('T-shirt', 0, () => 0.5)
    expect(tiles).toHaveLength(6)
    expect(tiles.every((tile) => isLetterChar(tile.char))).toBe(true)
  })
})

describe('questionTypeFor', () => {
  it('三种题型轮换出现', () => {
    expect(questionTypeFor(0, 3)).toBe('picture')
    expect(questionTypeFor(1, 3)).toBe('listen')
    expect(questionTypeFor(2, 3)).toBe('puzzle')
    expect(questionTypeFor(3, 3)).toBe('picture')
  })

  it('没有插画的词条不出看图题（题面会空白）', () => {
    expect(questionTypeFor(0, 3, false)).toBe('listen')
    expect(questionTypeFor(1, 3, false)).toBe('puzzle')
    expect(questionTypeFor(2, 3, false)).toBe('listen')
  })
})
