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
import crypto from 'node:crypto'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseCmudict, syllabifyWord } from '../src/data/syllabify.ts'
import { fallbackSyllabify, isCleanSegment, segmentKey } from '../src/data/syllableText.ts'
import { WORD_SYLLABLE_OVERRIDES } from '../src/data/syllableOverrides.ts'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CACHE_DIR = path.join(ROOT, 'scripts', '.cache')
const CMUDICT_PATH = path.join(CACHE_DIR, 'cmudict.dict')
const CMUDICT_COMMIT = '74790861f652b15e4ac49015a90074ad62a27690'
const CMUDICT_SHA256 = '81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22'
const CMUDICT_URL = 'https://raw.githubusercontent.com/cmusphinx/cmudict/' + CMUDICT_COMMIT + '/cmudict.dict'
const OUT_FILE = path.join(ROOT, 'public', 'data', 'syllables.json')

function fileSha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function ensurePinnedCmudict(file) {
  const actual = fileSha256(file)
  if (actual !== CMUDICT_SHA256) {
    throw new Error('cmudict SHA-256 不匹配：' + actual + '，应为 ' + CMUDICT_SHA256)
  }
}

function downloadCmudict(target) {
  fs.mkdirSync(CACHE_DIR, { recursive: true })
  const temp = target + '.tmp-' + process.pid
  const args = ['-fL', '--show-error', '--connect-timeout', '20', '--max-time', '180', '--retry', '2']
  const proxy = process.env.CMUDICT_PROXY || process.env.HTTPS_PROXY || process.env.https_proxy
  if (proxy) args.push('-x', proxy)
  args.push('-o', temp, CMUDICT_URL)
  console.log('下载固定版本 cmudict ' + CMUDICT_COMMIT + ' 到 ' + target + (proxy ? '（代理 ' + proxy + '）' : '（直连）') + '…')
  try {
    execFileSync('curl', args, { stdio: ['ignore', 'inherit', 'inherit'] })
    ensurePinnedCmudict(temp)
    // 只有下载成功且哈希匹配后才替换正式缓存，避免留下半文件。
    fs.renameSync(temp, target)
  } catch (error) {
    try { fs.unlinkSync(temp) } catch {}
    throw error
  }
}

function ensureCmudict() {
  const custom = process.env.CMUDICT_PATH
  if (custom) {
    if (!fs.existsSync(custom)) throw new Error('CMUDICT_PATH 指向的文件不存在：' + custom)
    const sha256 = fileSha256(custom)
    if (sha256 !== CMUDICT_SHA256) {
      console.warn('警告：正在使用非固定 cmudict；产物会记录实际 SHA-256，不能视为可复现的固定输入。')
    }
    return { path: custom, sha256, pinned: sha256 === CMUDICT_SHA256 }
  }
  if (fs.existsSync(CMUDICT_PATH)) {
    try {
      ensurePinnedCmudict(CMUDICT_PATH)
      return { path: CMUDICT_PATH, sha256: CMUDICT_SHA256, pinned: true }
    } catch (error) {
      console.warn('现有 cmudict 缓存未通过哈希校验，将重新下载：' + error.message)
    }
  }
  downloadCmudict(CMUDICT_PATH)
  return { path: CMUDICT_PATH, sha256: CMUDICT_SHA256, pinned: true }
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

const cmudict = ensureCmudict()
const dict = parseCmudict(fs.readFileSync(cmudict.path, 'utf8'))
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
  sources: {
    cmudict: {
      commit: cmudict.pinned ? CMUDICT_COMMIT : null,
      sha256: cmudict.sha256,
      pinned: cmudict.pinned,
    },
  },
  words: sorted,
}
const outTemp = OUT_FILE + '.tmp-' + process.pid
try {
  fs.writeFileSync(outTemp, JSON.stringify(payload), 'utf8')
  fs.renameSync(outTemp, OUT_FILE)
} catch (error) {
  try { fs.unlinkSync(outTemp) } catch {}
  throw error
}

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
