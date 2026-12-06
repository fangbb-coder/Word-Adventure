import { describe, expect, it } from 'vitest'
import { gradesOf, volumesOf } from './textbooks'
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

describe('gradesOf', () => {
  it('按学段习惯排序，且只出现索引里真有的年级', () => {
    const books = [
      book({ grade: '六年级' }),
      book({ grade: '三年级' }),
      book({ grade: '四年级' }),
      book({ grade: '五年级' }),
    ]
    expect(gradesOf(books)).toEqual(['三年级', '四年级', '五年级', '六年级'])
  })

  it('索引里出现的新年级会自动出现（不再受硬编码白名单限制）', () => {
    const books = [book({ grade: '一年级' }), book({ grade: '三年级' })]
    expect(gradesOf(books)).toEqual(['一年级', '三年级'])
  })

  it('没见过的年级值排在已知年级之后', () => {
    const books = [book({ grade: '预备级' }), book({ grade: '三年级' })]
    expect(gradesOf(books)).toEqual(['三年级', '预备级'])
  })

  it('空值被忽略，空索引返回空数组', () => {
    expect(gradesOf([])).toEqual([])
    expect(gradesOf([book({ grade: '' })])).toEqual([])
  })
})

describe('volumesOf', () => {
  it('上册在下册之前', () => {
    const books = [book({ volume: '下册' }), book({ volume: '上册' })]
    expect(volumesOf(books)).toEqual(['上册', '下册'])
  })

  it('指定年级时只看该年级下的册次', () => {
    const books = [
      book({ grade: '三年级', volume: '上册' }),
      book({ grade: '四年级', volume: '下册' }),
      book({ grade: '四年级', volume: '上册' }),
    ]
    expect(volumesOf(books, '四年级')).toEqual(['上册', '下册'])
    expect(volumesOf(books, '三年级')).toEqual(['上册'])
  })

  it('空索引返回空数组', () => {
    expect(volumesOf([])).toEqual([])
  })
})
