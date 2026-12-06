#!/usr/bin/env node
/**
 * 为词库里的每个词头生成「不含原词的视觉场景描述」，供生图脚本使用。
 *
 * 为什么需要这一步：
 *   1) 把英文原词塞进生图提示词，模型经常把单词写在画面上 —— 对拼写练习等于直接给答案；
 *   2) 中文释义 flux 理解很弱（floor「地板」会画成草地），抽象词/多义词尤其容易跑偏。
 * 做法：先用 Workers AI 文本模型（@cf/meta/llama-3.1-8b-instruct）把每个词头改写成
 *       一句只描述「看得见的东西」的英文场景描述，再交给 flux 作画。
 *
 * 输入：D:/程序/07-ai-poc/Textbooks_download/教学资料/英语单词素材包/words.jsonl
 * 输出：data/word-scenes.json   { "<规范化词头键>": "<场景描述>" }
 *
 * 两轮策略：
 *   第一轮用统一指令生成；若描述里又复述了原词（模型爱写 "a red apple"），
 *   该词不算失败而是进第二轮，用逐条「禁止出现该词」的指令再生成一次；
 *   第二轮仍复述原词就接受（这类描述其实比老模板更具体），并在输出里标记。
 *
 * 用法：
 *   node scripts/generate-word-scenes.mjs                 # 补齐所有缺的（可断点续跑）
 *   node scripts/generate-word-scenes.mjs --limit 20      # 只跑前 20 条
 *   node scripts/generate-word-scenes.mjs --only apple    # 只跑指定词头
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC =
  process.env.WORDS_SRC ??
  'D:/程序/07-ai-poc/Textbooks_download/教学资料/英语单词素材包/words.jsonl'
const OUT_FILE = join(ROOT, 'data', 'word-scenes.json')
const ENV_FILE = join(ROOT, '.env.ai')
const MODEL = '@cf/meta/llama-3.1-8b-instruct'
const BATCH = 25
const BATCH_STRICT = 15
const CONCURRENCY = Number(process.env.SCENE_CONCURRENCY || 3)

const args = process.argv.slice(2)
function flag(name) {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : ''
}
const LIMIT = Number(flag('--limit') || 0)
const ONLY = (flag('--only') || '').toLowerCase()

function canonicalKey(head) {
  return head.toLowerCase().replace(/[^a-z]/g, '')
}

function readEnvFile() {
  const env = {}
  if (!existsSync(ENV_FILE)) return env
  for (const line of readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/)
    if (m) env[m[1]] = m[2]
  }
  return env
}

const INSTRUCTION = [
  'You prepare picture-book scene descriptions for a children English textbook.',
  'For each numbered line write ONE short scene description in English (max 14 words) that a painter can draw.',
  'Strict rules:',
  '- Describe only what is VISIBLE: people, objects, actions, setting.',
  '- Never quote, repeat or paraphrase the English text of the item. The picture must not show those words.',
  '- No letters, no writing, no signs, no labels, no text of any kind in the picture.',
  '- One clear main subject on a plain simple background.',
  '- Use the Chinese meaning only to understand the concept.',
  '- For an abstract word, show a concrete object or action that expresses the idea.',
  '- For a sentence, show the situation it describes.',
  'Answer with exactly one line per item, format: <number>|<description>',
].join(' ')

async function callModel(env, body) {
  const res = await fetch(
    'https://api.cloudflare.com/client/v4/accounts/' + env.CLOUDFLARE_ACCOUNT_ID + '/ai/run/' + MODEL,
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + env.CLOUDFLARE_AI_TOKEN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ messages: [{ role: 'user', content: body }], max_tokens: 1200 }),
    }
  )
  const text = await res.text()
  let payload = null
  try {
    payload = JSON.parse(text)
  } catch {
    payload = null
  }
  if (!payload || !payload.success) {
    return { ok: false, message: 'HTTP ' + res.status + ' ' + text.slice(0, 240) }
  }
  const result = payload.result
  const content =
    (result && result.response) ||
    (result && result.choices && result.choices[0] && result.choices[0].message.content) ||
    ''
  return { ok: true, content, neurons: result && result.usage && result.usage.neurons }
}

/**
 * 单词类词头：描述里若又出现了原词，模型很可能把它写到画面上。
 * 短语类放行（描述里出现短语里的具体名词是正常的，
 * 例如 bus stop 画成「一辆黄色公交停在路边」）。
 */
function leaksHead(head, desc) {
  const tokens = head.toLowerCase().split(/\s+/).filter(Boolean)
  if (tokens.length !== 1) return false
  const token = tokens[0].replace(/[^a-z']/g, '')
  if (token.length < 3) return false
  const pattern = new RegExp('\\b' + token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i')
  return pattern.test(desc)
}

/** 解析模型输出：每行 <序号>|<描述>；模型偶尔会带序号前缀或空行，容错处理 */
function parseScenes(content, batch) {
  const out = {}
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const m = line.match(/^(\d{1,3})\s*[\|\.\):-]\s*(.+)$/)
    if (!m) continue
    const index = Number(m[1]) - 1
    if (index < 0 || index >= batch.length) continue
    let desc = m[2].trim().replace(/^["']|["']$/g, '')
    if (!desc) continue
    out[batch[index].key] = desc
  }
  return out
}

async function main() {
  mkdirSync(dirname(OUT_FILE), { recursive: true })
  const env = readEnvFile()
  if (!env.CLOUDFLARE_AI_TOKEN || !env.CLOUDFLARE_ACCOUNT_ID) {
    throw new Error('缺少凭据：把 CLOUDFLARE_AI_TOKEN / CLOUDFLARE_ACCOUNT_ID 写进 .env.ai')
  }

  const raw = readFileSync(SRC, 'utf8')
  const map = new Map()
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue
    let entry = null
    try {
      entry = JSON.parse(line)
    } catch {
      continue
    }
    const head = typeof entry['英文'] === 'string' ? entry['英文'].trim() : ''
    if (!head) continue
    const key = canonicalKey(head)
    if (!key) continue
    if (!map.has(key)) {
      map.set(key, {
        key,
        head,
        meaning: String(entry['中文释义'] || '').split(/[；;，,]/)[0].trim(),
      })
    }
  }

  let all = [...map.values()]
  all.sort((a, b) => (a.key < b.key ? -1 : 1))

  const scenes = {}
  if (existsSync(OUT_FILE)) {
    try {
      Object.assign(scenes, JSON.parse(readFileSync(OUT_FILE, 'utf8')))
    } catch {
      console.log('已有场景文件损坏，忽略并重跑')
    }
  }

  let pending = all.filter((item) => !scenes[item.key])
  if (ONLY) pending = pending.filter((item) => item.key === canonicalKey(ONLY))
  console.log('词头总数 ' + all.length + '，已有场景 ' + Object.keys(scenes).length + '，待生成 ' + pending.length + ' 条')
  if (LIMIT > 0) pending = pending.slice(0, LIMIT)
  if (pending.length === 0) {
    console.log('没有需要生成的词头')
    return
  }

  let neurons = 0

  /** 跑一批：strict=true 时用逐条禁止原词的指令；返回仍然泄漏的词 */
  async function runBatches(items, size, strict) {
    const batches = []
    for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size))
    const leaked = []
    const missing = []
    let cursor = 0
    let done = 0

    async function worker() {
      while (true) {
        const index = cursor
        cursor += 1
        if (index >= batches.length) return
        const batch = batches[index]
        const body =
          INSTRUCTION +
          '\n\n' +
          batch
            .map((it, i) =>
              (i + 1) +
              '|' +
              it.head +
              '|' +
              it.meaning +
              (strict ? '   (do not use the word "' + it.head + '" anywhere in the answer)' : '')
            )
            .join('\n')
        let got = {}
        for (let attempt = 1; attempt <= 3 && Object.keys(got).length < batch.length; attempt += 1) {
          const res = await callModel(env, body)
          if (!res.ok) {
            console.log('[批次 ' + (index + 1) + '] 第 ' + attempt + ' 次失败：' + res.message.slice(0, 160))
            continue
          }
          neurons += res.neurons || 0
          got = { ...got, ...parseScenes(res.content, batch) }
          if (Object.keys(got).length < batch.length) {
            console.log('[批次 ' + (index + 1) + '] 只解析到 ' + Object.keys(got).length + '/' + batch.length + '，重试')
          }
        }
        for (const item of batch) {
          const desc = got[item.key]
          if (!desc) {
            missing.push(item.key)
            continue
          }
          if (!strict && leaksHead(item.head, desc)) {
            leaked.push(item)
            continue
          }
          scenes[item.key] = desc
          done += 1
        }
        writeFileSync(OUT_FILE, JSON.stringify(scenes, null, 0), 'utf8')
        if ((done + leaked.length + missing.length) % 200 === 0) {
          console.log('进度 ' + (done + leaked.length + missing.length) + '/' + items.length + '（可用 ' + done + '，待复检 ' + leaked.length + '，缺失 ' + missing.length + '，神经元 ' + neurons.toFixed(1) + '）')
        }
      }
    }

    const workers = []
    for (let i = 0; i < CONCURRENCY; i += 1) workers.push(worker())
    await Promise.all(workers)
    return { leaked, missing }
  }

  const first = await runBatches(pending, BATCH, false)
  console.log('第一轮完成：可用 ' + Object.keys(scenes).length + '，待复检 ' + first.leaked.length + '，缺失 ' + first.missing.length)

  if (first.leaked.length) {
    const second = await runBatches(first.leaked, BATCH_STRICT, true)
    console.log(
      '第二轮（逐条禁止原词）完成：补上 ' + (first.leaked.length - second.missing.length) + ' 条，仍缺 ' + second.missing.length + ' 条',
    )
  }

  console.log('本轮结束，神经元 ' + neurons.toFixed(1))
  console.log('场景总数 ' + Object.keys(scenes).length + ' -> ' + OUT_FILE)
  const missing = all.filter((item) => !scenes[item.key])
  if (missing.length) {
    console.log('仍缺 ' + missing.length + ' 条（前 40）：' + missing.slice(0, 40).map((x) => x.key).join(', '))
  }
}

main().catch(function (error) {
  console.error(error)
  process.exit(1)
})