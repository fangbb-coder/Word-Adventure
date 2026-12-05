#!/usr/bin/env node
/**
 * 为「小学英语单词素材包」的全部 4,437 个词头批量生成 TTS 发音（mp3）。
 *
 * 词表来源（只读）：D:/程序/07-ai-poc/Textbooks_download/教学资料/英语单词素材包/words.jsonl
 *   每行一条词条，取「英文」字段。
 *
 * 去重：同一个词在多本教材里会重复出现，且大小写/标点写法不一致
 *   （PE / pe、don't / don’t）。因此用「小写 + 去掉所有非字母字符」作为
 *   规范化词头键去重，得到 4,437 个词头——与素材包自带的 index_by_word.json
 *   查词索引键完全一致。
 *
 * 文件名：沿用项目里已有的 slug 约定（见 scripts/generate-audio.mjs）
 *   小写 -> 连续空白压成 - -> 去掉 [a-z0-9-] 以外的字符 -> 合并连续 - -> 去掉首尾 -
 *   例如 office worker -> office-worker.mp3、don’t -> dont.mp3。
 *   不同词头规范化后撞名时追加 -2 / -3 后缀并告警。
 *
 * 朗读文本：词头本身，只做非常窄的清洗（去掉尾部中文注释括号、
 *   " = " 之后的补充说明、首尾的 * ☆ … 等排版符号），
 *   文件名仍由原始词头算出，不受清洗影响。
 *
 * 依赖：Python 3 + edge-tts（pip install edge-tts）
 * 网络：edge-tts 直连微软会失败，必须走本机代理（默认 http://127.0.0.1:7897）。
 *   注意 edge-tts 7.x 只认 --proxy 参数，不读 EDGE_TTS_PROXY 环境变量，
 *   所以这里两者都给上。
 *
 * 用法：node scripts/generate-word-audio.mjs
 *   可反复运行：已存在且非空的 mp3 直接跳过，用于断点续跑。
 *   新词补音：把新词头补进 words.jsonl（或改 WORDS_SRC 指向别的 jsonl）再跑一次。
 */
import { spawn } from 'node:child_process'
import { appendFile, mkdir, readFile, rename, stat, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC =
  process.env.WORDS_SRC ??
  'D:/程序/07-ai-poc/Textbooks_download/教学资料/英语单词素材包/words.jsonl'
const OUT_DIR = join(ROOT, 'public/assets/audio')
const PROGRESS_FILE = join(OUT_DIR, '.audio-progress.log')

const PYTHON = process.env.PYTHON ?? 'python'
const VOICE = process.env.TTS_VOICE ?? 'en-GB-SoniaNeural'
const RATE = process.env.TTS_RATE ?? '-15%'
const PROXY = process.env.EDGE_TTS_PROXY ?? 'http://127.0.0.1:7897'
const CONCURRENCY = Number(process.env.TTS_CONCURRENCY ?? 16)
const MAX_ATTEMPTS = 3
const RETRY_DELAY_MS = 1000
const PROGRESS_EVERY = 50

/** 个别词的特殊读法 */
const SPOKEN = {
  pe: 'P E',
}

/** 个别词单独指定音色：their 用默认音色发音不清，换 Libby */
const VOICE_OVERRIDE = {
  their: 'en-GB-LibbyNeural',
}

const CJK = /[\u3400-\u9fff\uf900-\ufaff]/
/** 首尾的排版噪声符号 */
const EDGE_NOISE =
  /^[\u2026*\u2606\u2605\u00b7\u2022\u2013\u2014\s]+|[\u2026*\u2606\u2605\u00b7\u2022\u2013\u2014\s]+$/g

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 规范化词头键：小写 + 去掉所有非字母字符（用于去重，与素材包索引一致） */
function canonicalKey(head) {
  return head.toLowerCase().replace(/[^a-z]/g, '')
}

/** 文件名 slug */
function slugify(head) {
  return head
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** 朗读文本：只做很窄的清洗，清不出东西就原样返回 */
function speakText(head) {
  let text = head
  const eq = text.indexOf(' = ')
  if (eq > 0) text = text.slice(0, eq)
  // 尾部中文注释括号，例如 foot(复数 feet) -> foot
  text = text.replace(/[(（][^)）]*[)）]\s*$/, (m) => (CJK.test(m) ? '' : m))
  text = text.replace(EDGE_NOISE, '')
  text = text.trim()
  if (!text) return head
  // 清洗后必须还留有可读的拉丁字母，否则退回原词头
  if (!/[a-z]/i.test(text)) return head
  return text
}

/** 读素材包，取去重后的词头 */
async function loadWords() {
  const raw = await readFile(SRC, 'utf8')
  const byKey = new Map()
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue
    let entry
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    const head = entry['英文']
    if (typeof head !== 'string' || !head.trim()) continue
    const trimmed = head.trim()
    const key = canonicalKey(trimmed)
    if (!key) continue
    if (!byKey.has(key)) byKey.set(key, trimmed)
  }
  if (byKey.size === 0) throw new Error('未从 words.jsonl 解析到任何词头')
  return [...byKey.values()]
}

/** 分配 slug，撞名时追加 -2 / -3 */
function assignSlugs(heads) {
  const used = new Map()
  const items = []
  for (const head of heads) {
    const base = slugify(head)
    if (!base) {
      console.warn(`⚠ 词头「${head}」规范化后为空，跳过`)
      continue
    }
    let slug = base
    let n = 2
    while (used.has(slug)) {
      slug = base + '-' + n
      n += 1
    }
    if (slug !== base) {
      console.warn(
        `⚠ slug 冲突：「${head}」与「${used.get(base)}」都规范化成 "${base}"，改用 "${slug}"`,
      )
    }
    used.set(slug, head)
    const key = canonicalKey(head)
    items.push({
      head,
      slug,
      key,
      text: SPOKEN[key] ?? speakText(head),
      voice: VOICE_OVERRIDE[key] ?? VOICE,
    })
  }
  return items
}

function runTts(text, output, voice) {
  return new Promise((resolve, reject) => {
    const args = [
      '-m',
      'edge_tts',
      '--voice',
      voice,
      '--rate=' + RATE,
      '--text',
      text,
      '--write-media',
      output,
      '--no-progress',
    ]
    if (PROXY) args.push('--proxy', PROXY)
    const child = spawn(PYTHON, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, EDGE_TTS_PROXY: PROXY },
    })
    let stderr = ''
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else {
        const last = stderr.trim().split('\n').pop()
        reject(new Error(last || 'edge-tts 退出码 ' + code))
      }
    })
  })
}

/** 生成单个词的音频；已存在且非空则跳过 */
async function ensureAudio(item) {
  const target = join(OUT_DIR, item.slug + '.mp3')
  const info = await stat(target).catch(() => null)
  if (info && info.size > 0) return 'skip'
  const tmp = target + '.tmp.mp3'
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      await runTts(item.text, tmp, item.voice)
      const out = await stat(tmp).catch(() => null)
      if (!out || out.size === 0) throw new Error('edge-tts 生成了空文件')
      await rename(tmp, target)
      return 'created'
    } catch (error) {
      await unlink(tmp).catch(() => {})
      if (attempt === MAX_ATTEMPTS) {
        throw new Error(
          item.head + ' -> ' + item.slug + ' (朗读「' + item.text + '」): ' + error.message,
        )
      }
      await sleep(RETRY_DELAY_MS * attempt)
    }
  }
  return 'failed'
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  const started = Date.now()
  const heads = await loadWords()
  const items = assignSlugs(heads)
  console.log(
    '词头 ' +
      items.length +
      ' 个（素材包去重后），voice=' +
      VOICE +
      ' rate=' +
      RATE +
      ' proxy=' +
      PROXY +
      ' 并发=' +
      CONCURRENCY,
  )

  let created = 0
  let skipped = 0
  let confirmed = 0
  const failed = []
  let cursor = 0

  const workers = Array.from(
    { length: Math.min(CONCURRENCY, items.length) },
    async () => {
      while (true) {
        const index = cursor
        cursor += 1
        if (index >= items.length) return
        const item = items[index]
        try {
          const result = await ensureAudio(item)
          if (result === 'created') created += 1
          else skipped += 1
        } catch (error) {
          failed.push(item.head)
          console.error('✗ ' + error.message)
        }
        confirmed += 1
        if (confirmed % PROGRESS_EVERY === 0 || confirmed === items.length) {
          await appendFile(PROGRESS_FILE, confirmed + '/' + items.length + ' ' + item.head + '\n', 'utf8').catch(
            () => {},
          )
          console.log('进度 ' + confirmed + '/' + items.length + '  最后：' + item.head)
        }
      }
    },
  )

  await Promise.all(workers)

  const seconds = ((Date.now() - started) / 1000).toFixed(1)
  console.log(
    '完成：新增 ' + created + '，跳过 ' + skipped + '，失败 ' + failed.length + '，耗时 ' + seconds + 's',
  )
  if (failed.length > 0) {
    console.error('失败词头（' + failed.length + '）：' + failed.join(', '))
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
