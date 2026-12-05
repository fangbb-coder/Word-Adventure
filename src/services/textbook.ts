import type { LevelDef, TextbookMeta, TextbookUnit, WordEntry } from '../types'
import { DEFAULT_TEXTBOOK_ID } from '../data/textbooks'
import { LEVELS, UNIT_TITLES, WORDS } from '../data/words'

/** 一册教材的完整内容 */
export interface Textbook {
  id: string
  meta: TextbookMeta
  /** 单元清单，按单元序号升序 */
  units: TextbookUnit[]
  /** 词条（已带 levelId / category / difficulty / audio / image） */
  words: WordEntry[]
  /** 关卡定义 */
  levels: LevelDef[]
}

/** 默认教材的元数据：与素材包 books.json 中的条目一致 */
const DEFAULT_META: TextbookMeta = {
  id: DEFAULT_TEXTBOOK_ID,
  version: '人教版（主编：吴欣）',
  publisher: '人民教育出版社',
  editor: '分册主编：闫赤兵；主编：吴欣；副主编：马剑辉',
  editorSource: '',
  year: '2026年度',
  grade: '四年级',
  volume: '上册',
  cover: '/assets/textbooks/be6e00c8.jpg',
  platform:
    'https://basic.smartedu.cn/tchMaterial/detail?contentType=assets_document&contentId=be6e00c8-0068-8453-927f-646f6f753a5a',
  wordCount: WORDS.length,
  unitCount: Object.keys(UNIT_TITLES).length,
}

/**
 * 默认教材直接用内置静态词库：
 * - 词条 id 与历史数据一一对应，孩子的学习进度、错词本、金币完全不受影响
 * - 首屏无需等待网络请求
 */
export function defaultTextbook(): Textbook {
  return {
    id: DEFAULT_TEXTBOOK_ID,
    meta: DEFAULT_META,
    units: Object.keys(UNIT_TITLES)
      .map(Number)
      .sort((a, b) => a - b)
      .map((unit) => ({
        unit,
        name: UNIT_TITLES[unit],
        key: 'unit' + unit,
        count: WORDS.filter((word) => word.unit === unit).length,
      })),
    words: WORDS,
    levels: LEVELS,
  }
}

interface TextbookFile {
  id: string
  meta: TextbookMeta
  units: TextbookUnit[]
  words: WordEntry[]
  levels: LevelDef[]
}

/** 已加载的教材缓存：同一册不重复拉取 */
const cache = new Map<string, Textbook>()

/**
 * 加载一册教材。
 * 默认教材走静态词库；其余教材按需从 /data/textbooks/<id>.json 拉取。
 */
export async function loadTextbook(id: string): Promise<Textbook> {
  if (!id || id === DEFAULT_TEXTBOOK_ID) return defaultTextbook()
  const cached = cache.get(id)
  if (cached) return cached

  const response = await fetch('/data/textbooks/' + id + '.json')
  if (!response.ok) throw new Error('教材加载失败：' + id)
  const file = (await response.json()) as TextbookFile
  const textbook: Textbook = {
    id: file.id,
    meta: file.meta,
    units: file.units,
    words: file.words,
    levels: file.levels,
  }
  cache.set(id, textbook)
  return textbook
}

/** 教材索引（180 本）：家长中心打开选择器时才拉取 */
let indexPromise: Promise<TextbookMeta[]> | null = null

export function loadTextbookIndex(): Promise<TextbookMeta[]> {
  if (!indexPromise) {
    indexPromise = fetch('/data/textbooks/index.json')
      .then((response) => {
        if (!response.ok) throw new Error('教材索引加载失败')
        return response.json() as Promise<TextbookMeta[]>
      })
      .catch((error) => {
        // 失败时允许重试
        indexPromise = null
        throw error
      })
  }
  return indexPromise
}

/** 按年级与册次过滤教材索引 */
export function filterTextbooks(
  books: TextbookMeta[],
  grade: string,
  volume: string,
): TextbookMeta[] {
  return books.filter((book) => book.grade === grade && book.volume === volume)
}

/** 某册教材的某关包含的词条 */
export function wordsOfLevel(textbook: Textbook, levelId: number): WordEntry[] {
  return textbook.words.filter((word) => word.levelId === levelId)
}
