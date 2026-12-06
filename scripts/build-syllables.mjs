/**
 * 生成全量单词音节表。
 *
 * 输入：180 本教材的词条 + 默认词库 + CMU 发音词典
 * 输出：public/data/syllables.json
 *
 * 运行：node scripts/build-syllables.mjs
 * 需要 cmudict.dict（BSD 许可），缺少时自动下载到 scripts/.cache/。
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseCmudict, syllabifyWord } from '../src/data/syllabify.ts'
import { fallbackSyllabify, isCleanSegment, segmentKey } from '../src/data/syllableText.ts'
import { WORD_SYLLABLE_OVERRIDES } from '../src/data/syllableOverrides.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CACHE_DIR = path.join(ROOT, 'scripts', '.cache')
const CMUDICT_PATH = path.join(CACHE_DIR, 'cmudict.dict')
const CMUDICT_URL = 'https://raw.githubusercontent.com/cmusphinx/cmudict/master/cmudict.dict'
const OUT_FILE = path.join(ROOT, 'public', 'data', 'syllables.json')

function ensureCmudict() {
  if (process.env.CMUDICT_PATH && fs.existsSync(process.env.CMUDICT_PATH)) {
    return process.env.CMUDICT_PATH
  }
  if (fs.existsSync(CMUDICT_PATH)) return CMUDICT_PATH
  fs.mkdirSync(CACHE_DIR, { recursive: true })
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy || 'http://127.0.0.1:7897'
  console.log('下载 cmudict 到 ' + CMUDICT_PATH + '（代理 ' + proxy + '）…')
  execFileSync('curl', ['-sS', '-m', '180', '-x', proxy, '-o', CMUDICT_PATH, CMUDICT_URL], {
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  return CMUDICT_PATH
}

/** 收集所有教材里的单词与短语。 */
function collectWords() {
  const segments = new Set()
  const add = (text) => {
    const parts = String(text).trim().split(/\s+/).filter(Boolean)
    if (!parts.length) return
    // 含注释、句子等非清洁文本不做拼音分割
    if (!parts.every(isCleanSegment)) return
    for (const part of parts) {
      for (const chunk of part.split('-')) {
        const key = segmentKey(chunk)
        if (key) segments.add(key)
      }
    }
  }
  const textbookDir = path.join(ROOT, 'public', 'data', 'textbooks')
  for (const file of fs.readdirSync(textbookDir)) {
    if (!file.endsWith('.json') || file === 'index.json') continue
    const book = JSON.parse(fs.readFileSync(path.join(textbookDir, file), 'utf8'))
    for (const entry of book.words || []) {
      for (const part of String(entry.word).split(/\s+/)) if (part) add(part)
    }
  }
  const wordsSrc = fs.readFileSync(path.join(ROOT, 'src', 'data', 'words.ts'), 'utf8')
  const entryRe = /\{\s*id: '([^']+)',\s*word: '([^']+)'/g
  let match
  while ((match = entryRe.exec(wordsSrc))) {
    for (const part of match[2].split(/\s+/)) if (part) add(part)
  }
  return segments
}

/** 人工校对的音节覆盖层：按单词平铺后优先使用。 */
function collectOverrides() {
  const overrides = {}
  const goldSrc = fs.readFileSync(path.join(ROOT, 'src', 'data', 'syllables.ts'), 'utf8')
  const goldRe = /^\s{2}(?:'([^']+)'|([A-Za-z0-9_$]+)):\s*(\[\[.*?\]),?$/gm
  const gold = {}
  let match
  while ((match = goldRe.exec(goldSrc))) {
    gold[match[1] || match[2]] = JSON.parse(match[3].replace(/'/g, '"'))
  }
  const wordsSrc = fs.readFileSync(path.join(ROOT, 'src', 'data', 'words.ts'), 'utf8')
  const entryRe = /\{\s*id: '([^']+)',\s*word: '([^']+)'/g
  while ((match = entryRe.exec(wordsSrc))) {
    const groups = gold[match[1]]
    if (!groups) continue
    const parts = match[2].split(/\s+/).filter(Boolean)
    if (parts.length !== groups.length) continue
    for (let index = 0; index < parts.length; index += 1) {
      overrides[segmentKey(parts[index])] = groups[index].map((item) => item.toLowerCase())
    }
  }
  return overrides
}

const dict = parseCmudict(fs.readFileSync(ensureCmudict(), 'utf8'))
const segments = collectWords()
const overrides = collectOverrides()

const table = {}
const stats = { total: 0, fromCmudict: 0, fallback: 0, noDict: 0, alignFail: 0 }
const fallbackWords = []
for (const key of segments) {
  stats.total += 1
  let groups = null
  const prons = dict.get(key)
  if (prons) {
    for (const phones of prons) {
      const result = syllabifyWord(key, phones)
      if (result) {
        groups = result.groups
        break
      }
    }
    if (groups) stats.fromCmudict += 1
    else {
      stats.alignFail += 1
    }
  } else {
    stats.noDict += 1
  }
  if (!groups) {
    groups = fallbackSyllabify(key).map((item) => item.toLowerCase())
    stats.fallback += 1
    fallbackWords.push(key)
  }
  table[key] = groups
}

// 单词级人工校验覆盖（第二优先级）
let wordOverridden = 0
for (const [key, groups] of Object.entries(WORD_SYLLABLE_OVERRIDES)) {
  table[key] = groups
  wordOverridden += 1
}

// 默认册 110 条人工层优先级最高
let overridden = 0
for (const [key, groups] of Object.entries(overrides)) {
  table[key] = groups
  overridden += 1
}

const sorted = {}
for (const key of Object.keys(table).sort()) sorted[key] = table[key]
const payload = {
  version: 1,
  source: 'CMU Pronouncing Dictionary (cmudict) + 英语音节结构规则',
  words: sorted,
}
fs.writeFileSync(OUT_FILE, JSON.stringify(payload), 'utf8')

console.log('词条 ' + stats.total + ' 个单词')
console.log('  cmudict 发音对齐成功：' + stats.fromCmudict)
console.log('  cmudict 无词条：' + stats.noDict)
console.log('  对齐失败：' + stats.alignFail)
console.log('  兜底拼音分割：' + stats.fallback)
console.log('  单词级校验覆盖：' + wordOverridden)
console.log('  人工校对覆盖：' + overridden)
console.log('写入 ' + path.relative(ROOT, OUT_FILE) + ' (' + (fs.statSync(OUT_FILE).size / 1024).toFixed(1) + ' KB)')
if (fallbackWords.length) {
  console.log('兜底单词：' + fallbackWords.slice(0, 60).join(' '))
  if (fallbackWords.length > 60) console.log('  其余 ' + (fallbackWords.length - 60) + ' 个')
}
