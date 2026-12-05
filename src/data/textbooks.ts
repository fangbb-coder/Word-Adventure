/** 教材索引的静态类型与默认教材常量。教材清单在 public/data/textbooks/index.json，按需拉取。 */
import type { TextbookMeta } from '../types'

/**
 * 默认教材：人教版（主编：吴欣）四年级上册。
 * 应用内置词库（src/data/words.ts）即出自此册，所以缺省教材走静态词库，无需联网。
 */
export const DEFAULT_TEXTBOOK_ID = 'be6e00c8-0068-8453-927f-646f6f753a5a'

/** 年级与册次的全部取值（用于家长中心的分级选择） */
export const GRADES = ['三年级', '四年级', '五年级', '六年级']
export const VOLUMES = ['上册', '下册']

export type { TextbookMeta }
