#!/usr/bin/env node
/**
 * 从「小学英语单词素材包」生成应用内的教材数据集。
 *
 * 输入（只读）：
 *   <MATERIAL_DIR>/books.json            180 本教材的元数据
 *   <MATERIAL_DIR>/by_book/<文件>.json    每册的全部词条
 *   <MATERIAL_DIR>/words.jsonl           全部词条（用于建立「词头 → 发音文件」映射）
 *   <MATERIAL_DIR>/../小学英语/封面/      教材封面图
 *
 * 输出：
 *   public/data/textbooks/index.json      教材索引（家长中心分级选择用）
 *   public/data/textbooks/<id>.json       每册词表（词条 + 关卡切分 + 单元清单 + 元数据）
 *   public/assets/textbooks/<id8>.jpg     教材封面（sharp 压缩）
 *   src/data/textbooks.ts                 默认教材常量（供静态词库对齐与类型引用）
 *
 * 三个命名约定（务必与运行时一致）：
 *   1. 词条 id：默认册沿用 src/data/words.ts 的历史 id（学习进度按 id 存，不能变），
 *      其余教材用词头 slug（小写、空白转连字符、去掉其它符号），同册内撞名追加 -2。
 *   2. 发音文件：按「词头规范化键」在 words.jsonl 里首次出现的写法生成 slug，
 *      应用运行时用同一套规则推导文件名，两边必须一致。
 *   3. 插画文件：优先 public/assets/words/<词条 id>.webp（历史资源），
 *      其次 public/assets/words-gen/<规范化键>.webp（批量生成的新资源）。
 *
 * 用法：node scripts/build-textbooks.mjs [--material <目录>]
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { planBookIds } from './lib/textbook-ids.mjs'
import { atomicWriteJson } from './lib/qc-common.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const argIndex = process.argv.indexOf('--material')
const MATERIAL_DIR = resolve(
  argIndex > 0 ? process.argv[argIndex + 1] : 'D:/程序/07-ai-poc/Textbooks_download/教学资料/英语单词素材包',
)
const OUT_DATA = join(ROOT, 'public/data/textbooks')
const OUT_COVER = join(ROOT, 'public/assets/textbooks')
const WORDS_DIR = join(ROOT, 'public/assets/words')
const WORDS_GEN_DIR = join(ROOT, 'public/assets/words-gen')
const ID_REPORT_FILE = join(ROOT, 'scripts/reports/textbook-id-diff.json')
const ID_HISTORY_FILE = join(ROOT, 'scripts/reports/textbook-id-history.json')
const ALLOW_ID_DRIFT = process.argv.includes('--allow-id-drift')
const CHECK_IDS_ONLY = process.argv.includes('--check-ids')

/** 默认教材：人教版（主编：吴欣）四年级上册 —— 应用现有词库即出自此册 */
const DEFAULT_BOOK_ID = 'be6e00c8-0068-8453-927f-646f6f753a5a'

/** 一关最多多少个词（与现有 14 关的切分粒度一致） */
const LEVEL_SIZE = 10

/** 词头 → 文件名 slug：小写、空白转连字符、去掉其它符号 */
export function slugOf(word) {
  return String(word)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

/** 词头规范化键：小写 + 去掉所有非字母字符（用于跨教材归并同一词，与素材包索引一致） */
export function canonicalKey(head) {
  return String(head)
    .toLowerCase()
    .replace(/[^a-z]/g, '')
}

/**
 * 建立「规范化键 → 发音文件名」映射。
 * 素材包里同一个词在多本教材中写法不一（PE / pe、don't / don’t），
 * 音频按规范化键去重后只生成一份，文件名取该键在 words.jsonl 里首次出现的写法。
 */
async function buildAudioIndex() {
  const raw = await readFile(join(MATERIAL_DIR, 'words.jsonl'), 'utf8')
  const firstHead = new Map()
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue
    let entry
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    const head = typeof entry['英文'] === 'string' ? entry['英文'].trim() : ''
    if (!head) continue
    const key = canonicalKey(head)
    if (!key || firstHead.has(key)) continue
    firstHead.set(key, head)
  }
  const map = new Map()
  for (const [key, head] of firstHead) {
    const slug = slugOf(head)
    if (slug) map.set(key, slug)
  }
  return map
}

/**
 * by_book 文件名以「_<教材ID 前 8 位>.json」结尾，
 * 按 ID 前缀索引比按版本名拼字符串可靠（版本名里有全角/半角括号两种写法）。
 */
async function indexByBookFiles() {
  const files = await readdir(join(MATERIAL_DIR, 'by_book'))
  const map = new Map()
  for (const file of files) {
    const match = file.match(/_([0-9a-f]{8})\.json$/i)
    if (match) map.set(match[1].toLowerCase(), file)
  }
  return map
}

/**
 * 读取现有应用词库（src/data/words.ts），拿到词条顺序、单元、关卡归属与关卡标题。
 * 默认册必须与这份静态词库逐条对齐：孩子已有的关卡通关记录、错词本都按这些 id 与关卡号存。
 */
async function readLegacyBook() {
  const source = await readFile(join(ROOT, 'src/data/words.ts'), 'utf8')
  const entries = []
  const entryRe = /\{[^{}]*\bid: '([^']+)'[^{}]*\}/g
  for (const m of source.matchAll(entryRe)) {
    const body = m[0]
    const pick = (key) => {
      const hit = body.match(new RegExp('\\b' + key + ": '([^']*)'"))
      return hit ? hit[1] : ''
    }
    const num = (key) => {
      const hit = body.match(new RegExp('\\b' + key + ': (\\d+)'))
      return hit ? Number(hit[1]) : 0
    }
    entries.push({
      id: m[1],
      word: pick('word'),
      meaning: pick('meaning'),
      phonetic: pick('phonetic'),
      unit: num('unit'),
      levelId: num('levelId'),
      category: pick('category'),
      difficulty: num('difficulty'),
      emoji: pick('emoji'),
    })
  }
  const levels = []
  const levelRe = /\{\s*id:\s*(\d+),\s*unit:\s*(\d+),\s*title:\s*'([^']*)',\s*subtitle:\s*'([^']*)'\s*\}/g
  for (const m of source.matchAll(levelRe)) {
    levels.push({ id: Number(m[1]), unit: Number(m[2]), title: m[3], subtitle: m[4] })
  }
  const unitTitles = new Map()
  const unitBlock = source.slice(source.indexOf('UNIT_TITLES'))
  const unitRe = /(\d+):\s*'([^']*)'/g
  for (const m of unitBlock.matchAll(unitRe)) unitTitles.set(Number(m[1]), m[2])
  return { entries, levels, unitTitles }
}

/** 插画文件名候选：历史 id 命名优先，其次规范化键命名 */
function imageCandidates(id, key) {
  const names = []
  if (id) names.push(id)
  if (key && key !== id) names.push(key)
  return names
}

/** 同步查插画文件：返回 URL 或空串（不能是 Promise，否则会被序列化成 {}） */
function findImage(id, key) {
  for (const name of imageCandidates(id, key)) {
    for (const dir of [WORDS_DIR, WORDS_GEN_DIR]) {
      const file = join(dir, name + '.webp')
      if (existsSync(file)) return '/assets/' + (dir === WORDS_DIR ? 'words/' : 'words-gen/') + name + '.webp'
    }
  }
  return ''
}

/** 词长 → 难度（1 最易，4 最难） */
function difficultyOf(word) {
  const letters = String(word).replace(/[^A-Za-z]/g, '').length
  if (letters <= 3) return 1
  if (letters <= 5) return 2
  if (letters <= 8) return 3
  return 4
}

async function readOptionalJson(file) {
  if (!existsSync(file)) return null
  return JSON.parse(await readFile(file, 'utf8'))
}

async function main() {
  const books = JSON.parse(await readFile(join(MATERIAL_DIR, 'books.json'), 'utf8'))
  const legacy = await readLegacyBook()
  if (!legacy.entries.length || !legacy.levels.length) {
    throw new Error('静态词库 src/data/words.ts 解析失败，默认册无法对齐')
  }
  const bookFiles = await indexByBookFiles()
  const audioIndex = await buildAudioIndex()

  // 先读完素材并完成全部 ID 分配。发现未确认漂移时，在写任何教材/封面前中止。
  const sourceData = new Map()
  const idPlans = new Map()
  const idAudits = []
  const idHistory = (await readOptionalJson(ID_HISTORY_FILE)) || { version: 1, books: {} }
  let removedIdCount = 0
  let addedIdCount = 0
  let reusedIdCount = 0
  for (const book of books) {
    const id8 = String(book['教材ID']).slice(0, 8).toLowerCase()
    const sourceFile = bookFiles.get(id8)
    if (!sourceFile) continue
    const data = JSON.parse(await readFile(join(MATERIAL_DIR, 'by_book', sourceFile), 'utf8'))
    sourceData.set(book['教材ID'], data)
    if (book['教材ID'] === DEFAULT_BOOK_ID) continue
    const previous = await readOptionalJson(join(OUT_DATA, book['教材ID'] + '.json'))
    const previousWords = Array.isArray(previous?.words) ? previous.words : []
    const retired = idHistory.books?.[book['教材ID']] || {}
    const plan = planBookIds({
      entries: data['词条'] || [],
      previousWords,
      reservedIds: Object.keys(retired),
      slugOf,
      canonicalKey,
    })
    idPlans.set(book['教材ID'], plan)
    removedIdCount += plan.removed.length
    addedIdCount += plan.added.length
    reusedIdCount += plan.reusedCount
    idAudits.push({
      bookId: book['教材ID'],
      previousWordCount: previousWords.length,
      reusedCount: plan.reusedCount,
      addedCount: plan.added.length,
      removedCount: plan.removed.length,
      duplicateGroupCount: plan.duplicateGroups.length,
      added: plan.added,
      removed: plan.removed,
      duplicateGroups: plan.duplicateGroups,
    })
  }
  const idReport = {
    version: 1,
    generatedAt: new Date().toISOString(),
    allowIdDrift: ALLOW_ID_DRIFT,
    totals: {
      books: idAudits.length,
      reused: reusedIdCount,
      added: addedIdCount,
      removed: removedIdCount,
    },
    books: idAudits,
  }
  atomicWriteJson(ID_REPORT_FILE, idReport)
  console.log('稳定 ID 预检：复用 ' + reusedIdCount + '，新增 ' + addedIdCount + '，退役 ' + removedIdCount)
  if (removedIdCount > 0 && !ALLOW_ID_DRIFT) {
    if (CHECK_IDS_ONLY) {
      console.error('检测到 ' + removedIdCount + ' 个旧词条 ID 无法按业务键复用；详见 ' + ID_REPORT_FILE)
      console.error('请核对释义/单元变化。确认这些 ID 应退役后，使用 --allow-id-drift 构建并记录墓碑。')
      process.exitCode = 1
      return
    }
    throw new Error(
      '检测到 ' + removedIdCount + ' 个旧词条 ID 无法按业务键复用，已在写入前中止。' +
      '请核对 scripts/reports/textbook-id-diff.json；确认后使用 --allow-id-drift。',
    )
  }
  if (CHECK_IDS_ONLY) {
    console.log('ID 检查完成，未生成教材或封面：' + ID_REPORT_FILE)
    return
  }

  await mkdir(OUT_DATA, { recursive: true })
  await mkdir(OUT_COVER, { recursive: true })

  const index = []
  let missing = 0
  let defaultInfo = null
  let withImage = 0
  let withAudio = 0

  for (const book of books) {
    const id8 = String(book['教材ID']).slice(0, 8).toLowerCase()
    const file = bookFiles.get(id8)
    if (!file) {
      console.warn('缺少 by_book 文件：教材ID 前缀 ' + id8)
      missing++
      continue
    }
    const data = sourceData.get(book['教材ID'])
    if (!data) throw new Error('预检后缺少教材数据：' + book['教材ID'])
    const entries = data['词条'] || []

    // 按单元标准名分组，保持词表原始顺序
    const unitOrder = []
    const unitMap = new Map()
    for (const entry of entries) {
      const key = entry['单元标准名']
      if (!unitMap.has(key)) {
        unitMap.set(key, { key: key, name: entry['单元'], words: [] })
        unitOrder.push(key)
      }
      unitMap.get(key).words.push(entry)
    }

    const isDefault = book['教材ID'] === DEFAULT_BOOK_ID
    const idPlan = isDefault ? null : idPlans.get(book['教材ID'])
    let words = []
    let levels = []

    if (isDefault) {
      // 默认册逐条对齐静态词库：顺序、单元、关卡归属、关卡标题全部照搬，
      // 只从素材包补页码等附加字段。孩子已有的通关记录与错词本按这些 id、关卡号存。
      const materialMap = new Map()
      unitOrder.forEach(function (key, unitIndex) {
        const unitNo = unitIndex + 1
        for (const entry of unitMap.get(key).words) {
          const mapKey = unitNo + '|' + String(entry['英文']).trim().toLowerCase()
          if (!materialMap.has(mapKey)) materialMap.set(mapKey, entry)
        }
      })
      words = legacy.entries.map(function (item) {
        const canonical = canonicalKey(item.word)
        const entry = materialMap.get(item.unit + '|' + item.word.toLowerCase())
        // 发音优先用词条 id 对应的文件：静态词库运行时就是这样取名的
        const audio = existsSync(join(ROOT, 'public/assets/audio', item.id + '.mp3'))
          ? item.id
          : audioIndex.get(canonical) || ''
        const image = findImage(item.id, canonical)
        if (audio) withAudio++
        if (image) withImage++
        return {
          id: item.id,
          word: item.word,
          meaning: item.meaning,
          phonetic: item.phonetic,
          unit: item.unit,
          unitKey: 'unit' + item.unit,
          unitName: legacy.unitTitles.get(item.unit) || 'Unit ' + item.unit,
          levelId: item.levelId,
          star: entry ? entry['二级词'] === true : false,
          page: entry ? String(entry['教材页码'] || '') : '',
          category: item.category,
          difficulty: item.difficulty || difficultyOf(item.word),
          emoji: item.emoji,
          audio: audio,
          image: image,
        }
      })
      levels = legacy.levels.map(function (level) {
        return { id: level.id, unit: level.unit, title: level.title, subtitle: level.subtitle }
      })
    } else {
      let levelId = 0
      unitOrder.forEach(function (key, unitIndex) {
        const unit = unitMap.get(key)
        const unitNo = unitIndex + 1
        let chunk = 0
        for (let i = 0; i < unit.words.length; i += 1) {
          if (i % LEVEL_SIZE === 0) {
            levelId += 1
            chunk += 1
            levels.push({ id: levelId, unit: unitNo, title: unit.name, subtitle: '第 ' + chunk + ' 关' })
          }
          const entry = unit.words[i]
          const head = String(entry['英文']).trim()
          const id = idPlan.idByEntry.get(entry)
          if (!id) throw new Error('词条缺少稳定 ID 分配：' + head)
          const canonical = canonicalKey(head)
          const audio = audioIndex.get(canonical) || ''
          const image = findImage(id, canonical)
          if (audio) withAudio++
          if (image) withImage++
          words.push({
            id: id,
            word: head,
            meaning: String(entry['中文释义'] || ''),
            phonetic: String(entry['音标'] || ''),
            unit: unitNo,
            unitKey: key,
            unitName: unit.name,
            levelId: levelId,
            star: entry['二级词'] === true,
            page: String(entry['教材页码'] || ''),
            category: unit.name,
            difficulty: difficultyOf(head),
            audio: audio,
            image: image,
          })
        }
      })
    }

    // 封面：素材包里的相对路径是 ../小学英语/封面/xxx.jpg
    const coverSource = resolve(MATERIAL_DIR, String(book['封面'] || ''))
    const coverName = id8 + '.jpg'
    const coverTarget = join(OUT_COVER, coverName)
    let coverOk = false
    if (existsSync(coverSource)) {
      await sharp(coverSource)
        .resize({ width: 480, withoutEnlargement: true })
        .jpeg({ quality: 78 })
        .toFile(coverTarget)
      coverOk = true
    }

    const units = isDefault
      ? [...legacy.unitTitles.entries()]
          .sort(function (a, b) { return a[0] - b[0] })
          .map(function (pair) {
            const unitNo = pair[0]
            return {
              unit: unitNo,
              name: pair[1],
              key: 'unit' + unitNo,
              count: words.filter(function (word) { return word.unit === unitNo }).length,
            }
          })
      : unitOrder.map(function (key, index) {
          const unit = unitMap.get(key)
          return { unit: index + 1, name: unit.name, key: key, count: unit.words.length }
        })

    const meta = {
      id: book['教材ID'],
      version: String(book['版本'] || ''),
      publisher: String(book['出版社'] || ''),
      editor: String(book['编辑主编'] || ''),
      editorSource: String(book['编者信息来源'] || ''),
      year: String(book['教材年度'] || ''),
      grade: String(book['年级'] || ''),
      volume: String(book['册次'] || ''),
      cover: coverOk ? '/assets/textbooks/' + coverName : '',
      platform: String(book['平台详情页'] || ''),
      wordCount: words.length,
      unitCount: units.length,
    }

    await writeFile(
      join(OUT_DATA, book['教材ID'] + '.json'),
      JSON.stringify({ id: book['教材ID'], meta: meta, units: units, words: words, levels: levels }),
    )
    index.push(meta)

    if (isDefault) {
      defaultInfo = { words: words.length, levels: levels.length, units: units.length }
    }
  }

  await writeFile(join(OUT_DATA, 'index.json'), JSON.stringify(index))

  if (ALLOW_ID_DRIFT && removedIdCount > 0) {
    idHistory.version = 1
    if (!idHistory.books) idHistory.books = {}
    const retiredAt = new Date().toISOString()
    for (const audit of idAudits) {
      if (!audit.removed.length) continue
      if (!idHistory.books[audit.bookId]) idHistory.books[audit.bookId] = {}
      for (const item of audit.removed) {
        idHistory.books[audit.bookId][item.id] = {
          key: item.key,
          word: item.word,
          meaning: item.meaning,
          retiredAt,
        }
      }
    }
    atomicWriteJson(ID_HISTORY_FILE, idHistory)
    console.log('已记录 ' + removedIdCount + ' 个退役 ID 墓碑：' + ID_HISTORY_FILE)
  }
  console.log('教材数：' + index.length + '（缺 by_book 文件 ' + missing + ' 本）')
  console.log('索引写入：' + join(OUT_DATA, 'index.json'))
  console.log('词表写入：' + OUT_DATA)
  console.log('封面写入：' + OUT_COVER)
  console.log('带发音的词条：' + withAudio + ' / 带插画的词条：' + withImage)
  if (defaultInfo) console.log('默认册：' + JSON.stringify(defaultInfo))
}

main().catch(function (error) {
  console.error(error)
  process.exit(1)
})
