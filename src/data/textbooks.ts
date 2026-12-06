/** 教材索引的静态类型与默认教材常量。教材清单在 public/data/textbooks/index.json，按需拉取。 */
import type { TextbookMeta } from '../types'

/**
 * 默认教材：人教版（主编：吴欣）四年级上册。
 * 应用内置词库（src/data/words.ts）即出自此册，所以缺省教材走静态词库，无需联网。
 */
export const DEFAULT_TEXTBOOK_ID = 'be6e00c8-0068-8453-927f-646f6f753a5a'

/**
 * 年级与册次的**排序基准**，不是白名单。
 *
 * 家长中心显示哪些年级/册次，完全由教材索引里实际存在的取值决定 ——
 * 素材包里有的才会出现。平台的小学英语只从三年级开设（全国小学英语从三年级起），
 * 所以实际只会看到三～六年级；将来若补进一、二年级数据，选项会自动出现，不用改代码。
 *
 * 这两个表只用来定顺序：已知的按学段习惯排在前，没见过的排在后面按字典序。
 */
const GRADE_ORDER = [
  '一年级',
  '二年级',
  '三年级',
  '四年级',
  '五年级',
  '六年级',
  '七年级',
  '八年级',
  '九年级',
  '高中年级',
]
const VOLUME_ORDER = ['上册', '下册', '全一册']

function orderBy(values: string[], order: string[]): string[] {
  const set = new Set(values.filter((value) => value && value.trim()))
  const known = order.filter((value) => set.has(value))
  const rest = [...set].filter((value) => !order.includes(value)).sort()
  return [...known, ...rest]
}

/** 教材索引里出现过的年级，按学段习惯排序 */
export function gradesOf(books: TextbookMeta[]): string[] {
  return orderBy(
    books.map((book) => book.grade),
    GRADE_ORDER,
  )
}

/** 教材索引里出现过的册次；给了年级就只看该年级下的册次 */
export function volumesOf(books: TextbookMeta[], grade?: string): string[] {
  const pool = grade ? books.filter((book) => book.grade === grade) : books
  return orderBy(
    pool.map((book) => book.volume),
    VOLUME_ORDER,
  )
}

export type { TextbookMeta }
