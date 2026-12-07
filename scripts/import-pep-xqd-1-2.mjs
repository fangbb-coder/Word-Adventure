#!/usr/bin/env node
/**
 * 导入「人教新起点」小学英语一、二年级单词表（4 册）。
 *
 * 输入（只读）：
 *   D:/程序/07-ai-poc/Textbooks_download/教学资料/小学英语/人教新起点_一二年级_单词表/
 *     pep_xqd_grades_1_2_vocabulary.json   自包含的 books → units → words 结构
 *     封面/pep_xqd_{1a,1b,2a,2b}_cover.png  教材封面
 *
 * 输出（与 scripts/build-textbooks.mjs 生成的其他教材完全同构）：
 *   public/data/textbooks/<book_id>.json
 *   public/assets/textbooks/<book_id>.jpg
 *   public/data/textbooks/index.json     追加 4 条（按 id 幂等，重复运行不会重复追加）
 *
 * 教材 id 直接沿用素材的 book_id（pep_xqd_1a 等）：稳定、可读，且不会与平台 uuid 冲突。
 * 封面文件名用完整 id 而不是前 8 位——四本书前 8 位都是 pep_xqd_，取前 8 位会互相覆盖。
 *
 * 顺序要求：scripts/build-textbooks.mjs 只写入素材包的 180 本并覆盖 index.json，
 * 所以每次重建教材后都必须再跑一次本脚本，否则一、二年级会从索引里消失。
 * 本脚本按 id 幂等，重复运行只会覆盖这 4 本。
 *
 * 用法：node scripts/import-pep-xqd-1-2.mjs [--dry-run]
 */
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SRC_DIR = 'D:/程序/07-ai-poc/Textbooks_download/教学资料/小学英语/人教新起点_一二年级_单词表'
const SRC_FILE = join(SRC_DIR, 'pep_xqd_grades_1_2_vocabulary.json')
const COVER_DIR = join(SRC_DIR, '封面')
const OUT_DATA = join(ROOT, 'public/data/textbooks')
const OUT_COVER = join(ROOT, 'public/assets/textbooks')
const WORDS_DIR = join(ROOT, 'public/assets/words')
const WORDS_GEN_DIR = join(ROOT, 'public/assets/words-gen')
const AUDIO_DIR = join(ROOT, 'public/assets/audio')
const INDEX_FILE = join(OUT_DATA, 'index.json')

const DRY_RUN = process.argv.includes('--dry-run')

/** 一关最多多少个词，与 build-textbooks.mjs 的 LEVEL_SIZE 保持一致 */
const LEVEL_SIZE = 10

/** 词头 → 文件名 slug：小写、空白转连字符、去掉其它符号 */
function slugOf(word) {
  return String(word)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

/** 词头规范化键：小写 + 去掉所有非字母字符（插画按这个命名） */
function canonicalKey(word) {
  return String(word).toLowerCase().replace(/[^a-z]/g, '')
}

/** 词长 → 难度（与 build-textbooks.mjs 一致） */
function difficultyOf(word) {
  const letters = String(word).replace(/[^A-Za-z]/g, '').length
  if (letters <= 3) return 1
  if (letters <= 5) return 2
  if (letters <= 8) return 3
  return 4
}

/** 音标统一加斜杠，和内置词库的展示格式一致 */
function formatPhonetic(raw) {
  const value = String(raw || '').trim()
  if (!value) return ''
  if (value.startsWith('/') && value.endsWith('/')) return value
  return '/' + value + '/'
}

/** 按词条 id / 规范化键查找插画，规则与 build-textbooks.mjs 的 findImage 一致 */
function findImage(id, canonical) {
  const names = id === canonical ? [id] : [id, canonical]
  for (const name of names) {
    for (const dir of [WORDS_DIR, WORDS_GEN_DIR]) {
      const file = join(dir, name + '.webp')
      if (existsSync(file)) return '/assets/' + (dir === WORDS_DIR ? 'words/' : 'words-gen/') + name + '.webp'
    }
  }
  return ''
}

/** 发音文件名：优先 slug（与 generate-word-audio.mjs 一致） */
function findAudio(word) {
  const slug = slugOf(word)
  return slug && existsSync(join(AUDIO_DIR, slug + '.mp3')) ? slug : ''
}

async function main() {
  const source = JSON.parse(await readFile(SRC_FILE, 'utf8'))
  const index = JSON.parse(await readFile(INDEX_FILE, 'utf8'))
  if (!Array.isArray(index)) throw new Error('index.json 不是数组')

  const missingAudio = []
  const missingImage = []
  const metas = []

  for (const book of source.books) {
    const id = String(book.id)
    if (!/^[a-z0-9_-]+$/i.test(id)) throw new Error('教材 id 不安全：' + id)
    const idSet = new Set()
    const units = []
    const words = []
    const levels = []
    let levelId = 0

    book.units.forEach((unit, unitIndex) => {
      const unitNo = unitIndex + 1
      const unitName = 'Unit ' + unitNo
      units.push({ unit: unitNo, name: unitName, key: 'unit' + unitNo, count: unit.words.length })

      let chunk = 0
      unit.words.forEach((entry, rowIndex) => {
        if (rowIndex % LEVEL_SIZE === 0) {
          levelId += 1
          chunk += 1
          levels.push({ id: levelId, unit: unitNo, title: unitName, subtitle: '第 ' + chunk + ' 关' })
        }
        const head = String(entry.word).trim()
        let wordId = slugOf(head)
        if (!wordId) throw new Error('无法生成词条 id：' + head)
        // 同一册内 slug 撞名（如两个不同释义的同形词）追加序号
        if (idSet.has(wordId)) {
          let n = 2
          while (idSet.has(wordId + '-' + n)) n += 1
          wordId = wordId + '-' + n
        }
        idSet.add(wordId)

        const canonical = canonicalKey(head)
        const audio = findAudio(head)
        const image = findImage(wordId, canonical)
        if (!audio) missingAudio.push(head)
        if (!image) missingImage.push(head)

        words.push({
          id: wordId,
          word: head,
          meaning: String(entry.meaning || ''),
          phonetic: formatPhonetic(entry.phonetic),
          unit: unitNo,
          unitKey: 'unit' + unitNo,
          unitName,
          levelId,
          star: false,
          page: entry.textbook_page == null ? '' : String(entry.textbook_page),
          category: unitName,
          difficulty: difficultyOf(head),
          audio,
          image,
        })
      })
    })

    const coverName = id + '.jpg'
    const coverSource = join(COVER_DIR, id + '_cover.png')
    const meta = {
      id,
      version: '人教新起点（一年级起点）',
      publisher: String(book.publisher || '人民教育出版社'),
      editor: '—',
      editorSource: '',
      year: book.approval_year ? book.approval_year + ' 年审定' : '',
      grade: String(book.grade),
      volume: String(book.volume),
      cover: existsSync(coverSource) ? '/assets/textbooks/' + coverName : '',
      platform: String(book.wordlist_source_url || ''),
      wordCount: words.length,
      unitCount: units.length,
    }
    metas.push(meta)

    if (!DRY_RUN) {
      await writeFile(
        join(OUT_DATA, id + '.json'),
        JSON.stringify({ id, meta, units, words, levels }),
      )
      if (existsSync(coverSource)) {
        await sharp(coverSource).resize({ width: 480, withoutEnlargement: true }).jpeg({ quality: 78 }).toFile(join(OUT_COVER, coverName))
      }
    }
    console.log(
      id,
      meta.grade + meta.volume,
      '| 单元', units.length,
      '| 词条', words.length,
      '| 关卡', levels.length,
      '| 缺音频 ' + words.filter((w) => !w.audio).length,
      '| 缺图 ' + words.filter((w) => !w.image).length,
    )
  }

  // 幂等：先剔除同 id 的旧条目再追加，保持其余 180 条原顺序
  const newIds = new Set(metas.map((meta) => meta.id))
  const merged = index.filter((item) => !newIds.has(item.id)).concat(metas)
  if (!DRY_RUN) await writeFile(INDEX_FILE, JSON.stringify(merged))

  console.log('索引：' + index.length + ' → ' + merged.length + ' 本')
  console.log('缺音频 ' + [...new Set(missingAudio)].length + ' 个：' + [...new Set(missingAudio)].join(' | '))
  console.log('缺插画 ' + [...new Set(missingImage)].length + ' 个：' + [...new Set(missingImage)].join(' | '))
  if (DRY_RUN) console.log('（dry-run：未写入任何文件）')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
