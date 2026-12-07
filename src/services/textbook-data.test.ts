import { describe, expect, it } from 'vitest'
import { DEFAULT_TEXTBOOK_ID } from '../data/textbooks'
import { LEVELS, WORDS } from '../data/words'

/** 构建产物清单：教材词表、发音 mp3、教材封面 */
const bookFiles = import.meta.glob('/public/data/textbooks/*.json', {
  eager: true,
  query: '?raw',
  import: 'default',
})
const audioAssets = import.meta.glob('/public/assets/audio/*.mp3')
const coverAssets = import.meta.glob('/public/assets/textbooks/*.jpg')

const audioNames = new Set(
  Object.keys(audioAssets).map((path) => path.split('/').pop()!.replace(/\.mp3$/, '')),
)
const coverNames = new Set(
  Object.keys(coverAssets).map((path) => path.split('/').pop()!.replace(/\.jpg$/, '')),
)

interface BuiltWord {
  id: string
  word: string
  meaning: string
  unit: number
  levelId: number
  audio: string
  image: string
}

interface BuiltBook {
  id: string
  meta: { wordCount: number; unitCount: number; cover: string }
  units: { unit: number; count: number }[]
  levels: { id: number; unit: number; title: string; subtitle: string }[]
  words: BuiltWord[]
}

const index = JSON.parse(bookFiles['/public/data/textbooks/index.json'] as string) as {
  id: string
  cover: string
  wordCount: number
  unitCount: number
}[]

function loadBook(id: string): BuiltBook {
  return JSON.parse(bookFiles['/public/data/textbooks/' + id + '.json'] as string) as BuiltBook
}

describe('教材构建产物', () => {
  it('索引里有 184 本教材', () => {
    expect(index).toHaveLength(184)
    expect(new Set(index.map((item) => item.id)).size).toBe(184)
  })

  it('每本教材的词表文件都存在且词条数与索引一致', () => {
    for (const meta of index) {
      const book = loadBook(meta.id)
      expect(book.words).toHaveLength(meta.wordCount)
      expect(book.units).toHaveLength(meta.unitCount)
    }
  })

  it('词条的发音与插画字段都是字符串（不能是对象，否则界面判断会误判）', () => {
    for (const meta of index) {
      const book = loadBook(meta.id)
      for (const word of book.words) {
        expect(typeof word.image, meta.id + '/' + word.id).toBe('string')
        expect(typeof word.audio, meta.id + '/' + word.id).toBe('string')
        expect(word.audio.length, meta.id + '/' + word.id).toBeGreaterThan(0)
      }
    }
  })

  it('词条引用的发音文件与封面图片真实存在', () => {
    for (const meta of index) {
      const book = loadBook(meta.id)
      for (const word of book.words) {
        expect(audioNames.has(word.audio), meta.id + '/' + word.id + ' 缺发音 ' + word.audio).toBe(true)
      }
      // 封面文件名以 meta.cover 为准：平台教材用 id 前 8 位，导入教材可能用完整 id
      const coverName = String(meta.cover || '').split('/').pop()!.replace(/\.jpg$/, '')
      expect(coverName.length > 0 && coverNames.has(coverName), '缺封面 ' + meta.id).toBe(true)
    }
  })

  it('默认教材与静态词库逐条对齐，lebao 的旧进度仍然对得上', () => {
    const book = loadBook(DEFAULT_TEXTBOOK_ID)
    expect(book.words.map((word) => word.id)).toEqual(WORDS.map((word) => word.id))
    expect(book.words.map((word) => word.levelId)).toEqual(WORDS.map((word) => word.levelId))
    expect(book.words.map((word) => word.unit)).toEqual(WORDS.map((word) => word.unit))
    expect(book.levels.map((level) => level.id)).toEqual(LEVELS.map((level) => level.id))
    expect(book.levels.map((level) => level.title)).toEqual(LEVELS.map((level) => level.title))
  })

  it('单元词数声明与实际一致', () => {
    const book = loadBook(DEFAULT_TEXTBOOK_ID)
    for (const unit of book.units) {
      const actual = book.words.filter((word) => word.unit === unit.unit).length
      expect(unit.count).toBe(actual)
    }
  })
})
