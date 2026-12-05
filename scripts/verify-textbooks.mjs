// 教材数据校验：索引、词表、关卡、发音文件、插画文件必须自洽。
// 任一断言失败即以非 0 退出码结束，可直接作为回归门禁。
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const DATA_DIR = join(ROOT, 'public', 'data', 'textbooks')
const AUDIO_DIR = join(ROOT, 'public', 'assets', 'audio')
const COVER_DIR = join(ROOT, 'public', 'assets', 'textbooks')
const DEFAULT_ID = 'be6e00c8-0068-8453-927f-646f6f753a5a'

const failures = []
function check(cond, msg) {
  if (!cond) failures.push(msg)
}

const index = JSON.parse(readFileSync(join(DATA_DIR, 'index.json'), 'utf8'))
check(Array.isArray(index), 'index.json 不是数组')
check(index.length === 180, '教材数量应为 180，实际 ' + index.length)

const seenIds = new Set()
let totalWords = 0
let totalWithImage = 0
const audioNames = new Set()

for (const meta of index) {
  check(typeof meta.id === 'string' && meta.id.length > 0, '教材缺少 id')
  check(!seenIds.has(meta.id), '教材 id 重复：' + meta.id)
  seenIds.add(meta.id)
  for (const key of ['version', 'publisher', 'grade', 'volume']) {
    check(typeof meta[key] === 'string' && meta[key].length > 0, meta.id + ' 缺少 ' + key)
  }
  check(typeof meta.wordCount === 'number' && meta.wordCount > 0, meta.id + ' wordCount 非法')
  check(typeof meta.unitCount === 'number' && meta.unitCount > 0, meta.id + ' unitCount 非法')

  const id8 = meta.id.slice(0, 8).toLowerCase()
  check(existsSync(join(COVER_DIR, id8 + '.jpg')), meta.id + ' 缺少封面图片')

  const file = join(DATA_DIR, meta.id + '.json')
  if (!existsSync(file)) {
    failures.push(meta.id + ' 缺少词表文件')
    continue
  }
  const book = JSON.parse(readFileSync(file, 'utf8'))
  check(book.id === meta.id, meta.id + ' 词表 id 不一致')
  check(Array.isArray(book.words), meta.id + ' 缺少 words')
  check(book.words.length === meta.wordCount, meta.id + ' 词条数与索引不一致')
  check(Array.isArray(book.units) && book.units.length === meta.unitCount, meta.id + ' 单元数不一致')
  check(Array.isArray(book.levels) && book.levels.length > 0, meta.id + ' 缺少关卡')
  totalWords += book.words.length

  const levelIds = new Set((book.levels || []).map((l) => l.id))
  const perLevel = new Map()
  const perUnit = new Map()
  const wordIds = new Set()
  for (const w of book.words) {
    check(typeof w.id === 'string' && w.id.length > 0, meta.id + ' 存在空 id')
    check(!wordIds.has(w.id), meta.id + ' 词条 id 重复：' + w.id)
    wordIds.add(w.id)
    check(typeof w.word === 'string' && w.word.length > 0, meta.id + '/' + w.id + ' 缺单词')
    check(typeof w.meaning === 'string', meta.id + '/' + w.id + ' 缺释义')
    check(typeof w.audio === 'string' && w.audio.length > 0, meta.id + '/' + w.id + ' 缺发音字段')
    check(typeof w.image === 'string', meta.id + '/' + w.id + ' image 必须是字符串，实际 ' + typeof w.image)
    check(w.unit >= 1 && w.unit <= meta.unitCount, meta.id + '/' + w.id + ' 单元号越界')
    check(levelIds.has(w.levelId), meta.id + '/' + w.id + ' 关卡号无对应关卡')
    if (typeof w.audio === 'string' && w.audio) {
      audioNames.add(w.audio)
      check(existsSync(join(AUDIO_DIR, w.audio + '.mp3')), meta.id + '/' + w.id + ' 发音文件缺失：' + w.audio)
    }
    if (typeof w.image === 'string' && w.image) {
      totalWithImage++
      check(existsSync(join(ROOT, 'public', w.image.replace(/^\//, ''))), meta.id + '/' + w.id + ' 插画文件缺失：' + w.image)
    }
    perLevel.set(w.levelId, (perLevel.get(w.levelId) || 0) + 1)
    perUnit.set(w.unit, (perUnit.get(w.unit) || 0) + 1)
  }
  for (const level of book.levels || []) {
    check((perLevel.get(level.id) || 0) > 0, meta.id + ' 关卡 ' + level.id + ' 没有词条')
  }
  for (const unit of book.units || []) {
    check((perUnit.get(unit.unit) || 0) === unit.count, meta.id + ' 单元 ' + unit.unit + ' 词条数与声明不一致')
  }
}

// 默认册必须与静态词库逐条对齐（顺序、单元、关卡归属、关卡标题全同），
// 孩子的通关记录与错词本按这些 id、关卡号存，对不上就会张冠李戴
const source = readFileSync(join(ROOT, 'src', 'data', 'words.ts'), 'utf8')
const legacyEntries = []
for (const m of source.matchAll(/\{[^{}]*\bid: '([^']+)'[^{}]*\}/g)) {
  const body = m[0]
  const num = (key) => {
    const hit = body.match(new RegExp('\\b' + key + ': (\\d+)'))
    return hit ? Number(hit[1]) : 0
  }
  legacyEntries.push({ id: m[1], unit: num('unit'), levelId: num('levelId') })
}
const legacyLevels = [...source.matchAll(/\{\s*id:\s*(\d+),\s*unit:\s*(\d+),\s*title:\s*'([^']*)',\s*subtitle:\s*'([^']*)'\s*\}/g)].map((m) => ({
  id: Number(m[1]),
  unit: Number(m[2]),
  title: m[3],
  subtitle: m[4],
}))
const defaultBook = JSON.parse(readFileSync(join(DATA_DIR, DEFAULT_ID + '.json'), 'utf8'))
check(defaultBook.words.length === legacyEntries.length, '默认册词条数与静态词库不一致：' + defaultBook.words.length + ' vs ' + legacyEntries.length)
defaultBook.words.forEach(function (word, index) {
  const legacy = legacyEntries[index]
  if (!legacy) return
  check(word.id === legacy.id, '默认册第 ' + index + ' 条 id 不一致：' + word.id + ' vs ' + legacy.id)
  check(word.unit === legacy.unit, word.id + ' 单元号不一致')
  check(word.levelId === legacy.levelId, word.id + ' 关卡号不一致')
})
check(
  JSON.stringify(defaultBook.levels) === JSON.stringify(legacyLevels),
  '默认册关卡定义与静态词库不一致',
)

console.log('教材数：' + index.length)
console.log('词条总数：' + totalWords)
console.log('去重发音文件引用：' + audioNames.size)
console.log('带插画词条：' + totalWithImage)
console.log('默认册与静态词库逐条对齐：' + (defaultBook.words.length === legacyEntries.length))

if (failures.length > 0) {
  console.error('\n校验失败 ' + failures.length + ' 项：')
  for (const f of failures.slice(0, 40)) console.error('  - ' + f)
  if (failures.length > 40) console.error('  ... 其余 ' + (failures.length - 40) + ' 项省略')
  process.exit(1)
}
console.log('\n全部校验通过')
