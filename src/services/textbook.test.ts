import { describe, expect, it } from 'vitest'
import { DEFAULT_TEXTBOOK_ID } from '../data/textbooks'
import { WORDS, LEVELS } from '../data/words'
import { defaultTextbook, filterTextbooks } from './textbook'
import type { TextbookMeta } from '../types'

function book(overrides: Partial<TextbookMeta>): TextbookMeta {
  return {
    id: 'x',
    version: 'v',
    publisher: 'p',
    editor: 'e',
    editorSource: '',
    year: '2026年度',
    grade: '四年级',
    volume: '上册',
    cover: '',
    platform: '',
    wordCount: 10,
    unitCount: 6,
    ...overrides,
  }
}

describe('defaultTextbook', () => {
  it('默认教材就是内置词库，词条 id 与历史数据一致', () => {
    const textbook = defaultTextbook()
    expect(textbook.id).toBe(DEFAULT_TEXTBOOK_ID)
    expect(textbook.words).toBe(WORDS)
    expect(textbook.levels).toBe(LEVELS)
    // lebao 的学习进度按这些 id 记录，id 不能变
    expect(textbook.words.map((word) => word.id)).toContain('doctor')
    expect(textbook.words.map((word) => word.id)).toContain('cook-verb')
  })

  it('默认教材的元数据与素材包一致', () => {
    const meta = defaultTextbook().meta
    expect(meta.version).toBe('人教版（主编：吴欣）')
    expect(meta.publisher).toBe('人民教育出版社')
    expect(meta.editor).toContain('吴欣')
    expect(meta.grade).toBe('四年级')
    expect(meta.volume).toBe('上册')
    expect(meta.wordCount).toBe(110)
    expect(meta.unitCount).toBe(6)
  })

  it('单元清单覆盖全部单元且词数与词库一致', () => {
    const textbook = defaultTextbook()
    expect(textbook.units).toHaveLength(6)
    for (const unit of textbook.units) {
      const actual = textbook.words.filter((word) => word.unit === unit.unit).length
      expect(unit.count).toBe(actual)
    }
  })
})

describe('filterTextbooks', () => {
  const books = [
    book({ id: 'a', grade: '三年级', volume: '上册' }),
    book({ id: 'b', grade: '三年级', volume: '下册' }),
    book({ id: 'c', grade: '四年级', volume: '上册' }),
    book({ id: 'd', grade: '四年级', volume: '上册' }),
  ]

  it('按年级与册次过滤', () => {
    expect(filterTextbooks(books, '四年级', '上册').map((item) => item.id)).toEqual(['c', 'd'])
    expect(filterTextbooks(books, '三年级', '下册').map((item) => item.id)).toEqual(['b'])
  })

  it('没有匹配时返回空数组', () => {
    expect(filterTextbooks(books, '六年级', '上册')).toEqual([])
  })
})
