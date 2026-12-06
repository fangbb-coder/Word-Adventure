#!/usr/bin/env node
/**
 * 为「小学英语单词素材包」的全部词头批量生成插画（webp）。
 *
 * 词表来源（只读）：D:/程序/07-ai-poc/Textbooks_download/教学资料/英语单词素材包/words.jsonl
 *   去重规则与音频脚本一致：小写 + 去掉所有非字母字符，得到 4,437 个词头。
 *
 * 输出：public/assets/words-gen/<规范化词头键>.webp
 *   scripts/build-textbooks.mjs 的 findImage 会优先查 public/assets/words/<id>.webp，
 *   其次查 public/assets/words-gen/<规范化键>.webp，所以生完再跑一次 build 即可接入。
 *
 * 两条生图通道（--provider）：
 *   cloudflare  Workers AI 的 @cf/black-forest-labs/flux-1-schnell，
 *              凭据读本地 .env.ai（CLOUDFLARE_AI_TOKEN / CLOUDFLARE_ACCOUNT_ID）。
 *   minimax    连接器 connector__matrix__generate_image，额度不足会返回 err_code 402。
 *   auto       有 Cloudflare 凭据就用 cloudflare，否则 minimax。
 *
 * 用法：
 *   node scripts/generate-word-images.mjs                                  # 跑一轮
 *   node scripts/generate-word-images.mjs --provider cloudflare --concurrency 3
 *   node scripts/generate-word-images.mjs --wait-on-quota 30 --max-minutes 720  # 额度/日限额耗尽就等半小时再续
 *   node scripts/generate-word-images.mjs --limit 20                       # 只跑前 20 个
 *   node scripts/generate-word-images.mjs --only apple                     # 只跑指定词头
 *   node scripts/generate-word-images.mjs --dry-run                        # 只列清单，不调接口
 */
import { spawn } from 'node:child_process'
import { appendFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC =
  process.env.WORDS_SRC ??
  'D:/程序/07-ai-poc/Textbooks_download/教学资料/英语单词素材包/words.jsonl'
const OUT_DIR = join(ROOT, 'public/assets/words-gen')
const LEGACY_DIR = join(ROOT, 'public/assets/words')
const PROGRESS_FILE = join(OUT_DIR, '.image-progress.log')
const TMP_DIR = join(tmpdir(), 'wa-image-gen')
const ENV_FILE = join(ROOT, '.env.ai')
const IMAGE_TOOL = 'connector__matrix__generate_image'
const VIDEO_QUERY_TOOL = 'connector__matrix__query_video_generation'
const DEFAULT_BOOK_ID = 'be6e00c8-0068-8453-927f-646f6f753a5a'
const CF_MODEL = process.env.CLOUDFLARE_AI_MODEL ?? '@cf/black-forest-labs/flux-1-schnell'
/**
 * flux-1-schnell 的采样步数。计费按「图块数 × (4.8 + 9.6 × 步数)」算：
 * 1024×1024 = 4 图块 → 1 步 57.6、2 步 96、4 步 172.8 neurons。
 * 免费额度每天 10,000 neurons：4 步 ≈ 57 张/天，2 步 ≈ 104 张/天，1 步 ≈ 173 张/天。
 * 只接受 prompt / steps（seed、num_steps、width、height 会被判非法入参）。
 */
const CF_STEPS = Number(process.env.IMAGE_CF_STEPS ?? 4)

/**
 * 历史挂起的生成任务：占用着 credits，必须在余额充足时再次查询结果才会结算并释放。
 * （2026-12-05 实测：MiniMax-H3 视频任务，已生成成功但结果被扣费挡住）
 */
const PENDING_TASKS = [{ task_id: '434870550282654', model: 'MiniMax-H3' }]

const DELAY_MS = Number(process.env.IMAGE_DELAY_MS ?? 1200)
const MAX_ATTEMPTS = 3
const SIZE = 512
const CALL_TIMEOUT_MS = Number(process.env.IMAGE_CALL_TIMEOUT_MS ?? 120000)
/** 单个词头累计尝试多少次后放弃（防止坏词饿死队列） */
const MAX_ITEM_ATTEMPTS = Number(process.env.IMAGE_MAX_ITEM_ATTEMPTS ?? 8)

const args = process.argv.slice(2)
function flag(name) {
  const index = args.indexOf(name)
  // 注意是 >= 0：第一个参数就可能是目标开关（index > 0 会把它漏掉）
  return index >= 0 ? args[index + 1] : ''
}
const LIMIT = Number(flag('--limit') || 0)
const START = Number(flag('--start') || 0)
const ONLY = (flag('--only') || '').toLowerCase()
const DRY_RUN = args.includes('--dry-run')
/** 本次最多跑多少分钟（0 = 不限） */
const MAX_MINUTES = Number(flag('--max-minutes') || 0)
/** 并发数 */
const CONCURRENCY = Math.max(1, Number(flag('--concurrency') || process.env.IMAGE_CONCURRENCY || 1))
/** 额度或日限额耗尽时等多少分钟再重试（0 = 直接停） */
const WAIT_ON_QUOTA_MIN = Number(flag('--wait-on-quota') || 0)
/** 生图通道 */
const PROVIDER_FLAG = (flag('--provider') || 'auto').toLowerCase()

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 规范化词头键：小写 + 去掉所有非字母字符（与音频脚本、素材包索引一致） */
function canonicalKey(head) {
  return head.toLowerCase().replace(/[^a-z]/g, '')
}

/** 文件名 slug：与词条 id 的命名一致 */
function slugOf(word) {
  return String(word)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

/**
 * 生图提示词：统一绘本风格，画面里不出现任何文字。
 *
 * 优先用 data/word-scenes.json 预生成的场景描述（不含原词）：
 *   既不会把单词写在画面上（拼写题等于直接给答案），
 *   抽象词（floor / chore）也能画对，不会跑偏。
 * 没有场景描述时才退回「英文词 + 中文释义」的老模板。
 */
const NO_TEXT_CLAUSE =
  'A picture with absolutely no writing: no letters, no words, no numbers, ' +
  'no caption, no label, no signature, no watermark, no typography of any kind.'

function promptFor(head, meaning, scene) {
  if (scene) {
    return (
      NO_TEXT_CLAUSE +
      " A children's picture-book illustration of a scene: " +
      scene +
      '. Cute flat-vector cartoon, soft rounded shapes, bright cheerful colours, ' +
      'plain white background, single centred subject, friendly and safe for kids. ' +
      NO_TEXT_CLAUSE
    )
  }
  const hint = meaning ? meaning.split(/[；;，,、（(]/)[0].trim().slice(0, 16) : ''
  return (
    NO_TEXT_CLAUSE +
    " A children's picture-book illustration of a " +
    head +
    (hint ? ' (' + hint + ')' : '') +
    '. Cute flat-vector cartoon, soft rounded shapes, bright cheerful colours, ' +
    'plain white background, single centred subject, friendly and safe for kids. ' +
    NO_TEXT_CLAUSE
  )
}

/** 读预生成的场景描述（没有就返回空表，走老模板） */
function loadScenes() {
  const file = join(ROOT, 'data', 'word-scenes.json')
  if (!existsSync(file)) return {}
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    console.log('data/word-scenes.json 解析失败，改用老模板')
    return {}
  }
}

/** 读本地 .env.ai（gitignored，不会入库） */
function readEnvFile() {
  const env = {}
  if (!existsSync(ENV_FILE)) return env
  for (const line of readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/)
    if (m) env[m[1]] = m[2]
  }
  return env
}

/** 读词头：返回 出现次数（频次代理）、释义、是否属于默认册 */
async function loadHeads() {
  const raw = await readFile(SRC, 'utf8')
  const map = new Map()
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
    if (!key) continue
    const found = map.get(key)
    if (found) {
      found.count += 1
      continue
    }
    map.set(key, {
      key,
      head,
      meaning: String(entry['中文释义'] || ''),
      count: 1,
      inDefault: false,
    })
  }

  // 默认册（孩子正在用的那本）排在最前
  const bookFile = join(ROOT, 'public/data/textbooks', DEFAULT_BOOK_ID + '.json')
  if (existsSync(bookFile)) {
    const book = JSON.parse(await readFile(bookFile, 'utf8'))
    for (const word of book.words || []) {
      const found = map.get(canonicalKey(word.word))
      if (found) found.inDefault = true
    }
  }

  const list = [...map.values()]
  list.sort(function (a, b) {
    if (a.inDefault !== b.inDefault) return a.inDefault ? -1 : 1
    if (a.count !== b.count) return b.count - a.count
    return a.key < b.key ? -1 : 1
  })
  return list
}

/** 该词头是否已经有插画（历史资源或已生成） */
function alreadyHasImage(item) {
  if (existsSync(join(OUT_DIR, item.key + '.webp'))) return true
  const slug = slugOf(item.head)
  if (slug && existsSync(join(LEGACY_DIR, slug + '.webp'))) return true
  return false
}

/**
 * 调用连接器工具。
 * 注意：连接器失败时进程退出码仍是 0，真实结果在 stdout 的 JSON 里
 * （err_code / total_success / success_items），必须解析 JSON 判断，不能只看退出码。
 */
function callConnector(tool, argsFile, cwd) {
  return new Promise((resolve) => {
    // 用单条命令串而不是参数数组：参数数组配合 shell:true 会触发 DEP0190 告警
    const command = 'mcode-tools connector call ' + tool + ' --args-file "' + argsFile + '"'
    const child = spawn(command, { cwd, shell: true })
    let out = ''
    let err = ''
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      child.kill()
      resolve({ timeout: true, ok: false, quota: false, message: '调用超时（' + CALL_TIMEOUT_MS + 'ms）', fileName: '' })
    }, CALL_TIMEOUT_MS)
    child.stdout.on('data', (chunk) => {
      out += chunk.toString()
    })
    child.stderr.on('data', (chunk) => {
      err += chunk.toString()
    })
    child.on('close', () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(parseConnectorResult(out, err))
    })
  })
}

/** 解析连接器返回的业务结果 */
function parseConnectorResult(out, err) {
  const raw = out.trim()
  let payload = null
  try {
    payload = JSON.parse(raw)
  } catch {
    payload = null
  }
  if (!payload) {
    return {
      timeout: false,
      ok: false,
      quota: false,
      message: (raw || err || '无输出').slice(0, 300),
      fileName: '',
    }
  }
  const message = String(payload.message || '')
  const failed = (payload.failed_items && payload.failed_items[0]) || {}
  const errorText = String(failed.error_msg || message)
  const quota =
    payload.err_code === 402 ||
    (payload.total_failed > 0 && /needs at least 100 credits|pending charges|credits/i.test(errorText))
  const success = (payload.success_items && payload.success_items[0]) || null
  return {
    timeout: false,
    ok: Boolean(success),
    quota: quota,
    message: errorText.slice(0, 300),
    fileName: success ? String(success.file_name || '') : '',
  }
}

/** 尝试结算挂起的生成任务：余额够时查询结果即结算并释放占用 */
async function settlePendingTasks() {
  for (const task of PENDING_TASKS) {
    const argsFile = join(TMP_DIR, 'settle-' + task.task_id + '.json')
    await writeFile(argsFile, JSON.stringify(task), 'utf8')
    const result = await callConnector(VIDEO_QUERY_TOOL, argsFile, TMP_DIR)
    console.log('[' + task.task_id + '] 结算尝试：' + result.message.slice(0, 160))
  }
}
/** Cloudflare Workers AI 生图：返回 JPEG 字节 */
async function cloudflareGenerate(env, prompt) {
  const url =
    'https://api.cloudflare.com/client/v4/accounts/' +
    env.CLOUDFLARE_ACCOUNT_ID +
    '/ai/run/' +
    CF_MODEL
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + env.CLOUDFLARE_AI_TOKEN,
        'Content-Type': 'application/json',
      },
      // flux-1-schnell 只接受 prompt / steps：seed、num_steps、width、height 都会被判为非法入参
      body: JSON.stringify(CF_STEPS > 0 ? { prompt, steps: CF_STEPS } : { prompt }),
      signal: controller.signal,
    })
    const text = await response.text()
    let payload = null
    try {
      payload = JSON.parse(text)
    } catch {
      payload = null
    }
    if (!payload || !payload.success) {
      const message = payload
        ? JSON.stringify(payload.errors).slice(0, 300)
        : text.slice(0, 300)
      // 额度判断只看 HTTP 状态码与明确措辞：
      // 错误里常带 UUID，直接匹配 403/429 会把随机串里的数字当成状态码
      const quota =
        response.status === 429 ||
        response.status === 403 ||
        /daily limit|rate limit|quota|insufficient|exceeded your/i.test(message)
      return { ok: false, quota, message: 'HTTP ' + response.status + ' ' + message }
    }
    const image = payload.result && payload.result.image
    if (!image) return { ok: false, quota: false, message: '返回里没有 image 字段' }
    return {
      ok: true,
      quota: false,
      buffer: Buffer.from(image, 'base64'),
      neurons: payload.result.usage && payload.result.usage.neurons,
    }
  } catch (error) {
    return { ok: false, quota: false, message: error.message }
  } finally {
    clearTimeout(timer)
  }
}

/** MiniMax 连接器生图：返回落盘的临时文件路径 */
async function minimaxGenerate(item, prompt) {
  const argsFile = join(TMP_DIR, item.key + '.args.json')
  await writeFile(
    argsFile,
    JSON.stringify({
      requests: [
        {
          prompt: prompt,
          aspect_ratio: '1:1',
          area: '1K',
          output_format: 'jpeg',
          output_file: item.key + '.jpg',
        },
      ],
    }),
    'utf8',
  )
  const result = await callConnector(IMAGE_TOOL, argsFile, TMP_DIR)
  if (result.quota) return { ok: false, quota: true, message: result.message }
  if (!result.ok) return { ok: false, quota: false, message: result.message }
  const downloaded = join(TMP_DIR, result.fileName || item.key + '.jpg')
  try {
    const buffer = await readFile(downloaded)
    await rm(downloaded, { force: true })
    return { ok: true, quota: false, buffer }
  } catch (error) {
    return { ok: false, quota: false, message: '文件未落盘：' + error.message }
  }
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  await rm(TMP_DIR, { recursive: true, force: true })
  await mkdir(TMP_DIR, { recursive: true })

  const env = readEnvFile()
  const hasCloudflare = Boolean(env.CLOUDFLARE_AI_TOKEN && env.CLOUDFLARE_ACCOUNT_ID)
  const provider =
    PROVIDER_FLAG === 'auto' ? (hasCloudflare ? 'cloudflare' : 'minimax') : PROVIDER_FLAG
  if (provider === 'cloudflare' && !hasCloudflare) {
    throw new Error('缺少 Cloudflare 凭据：把 CLOUDFLARE_AI_TOKEN / CLOUDFLARE_ACCOUNT_ID 写进 .env.ai')
  }

  const heads = await loadHeads()
  const scenes = loadScenes()
  for (const item of heads) item.scene = scenes[item.key] || ''
  const withScene = heads.filter((item) => item.scene).length
  console.log('已有场景描述：' + withScene + '/' + heads.length + '（其余走老模板）')
  // 先按优先级排序、去掉已有插画的，再套 start/limit，
  // 否则 --limit 会被「已有插画」的词吃掉，实际要生成的数对不上
  let queue = heads.filter((item) => !alreadyHasImage(item))
  if (ONLY) {
    queue = queue.filter((item) => item.key === canonicalKey(ONLY))
  } else {
    if (START > 0) queue = queue.slice(START)
    if (LIMIT > 0) queue = queue.slice(0, LIMIT)
  }

  console.log('词头总数：' + heads.length)
  console.log('生图通道：' + provider + (provider === 'cloudflare' ? '（' + CF_MODEL + '）' : ''))
  console.log(
    '本次待生成：' + queue.length +
      '（并发 ' + CONCURRENCY +
      '，时限 ' + (MAX_MINUTES || '不限') +
      ' 分钟，额度不足等待 ' + (WAIT_ON_QUOTA_MIN || '不停') + ' 分钟）',
  )
  if (queue.length === 0) {
    console.log('全部已有插画，无需处理')
    return
  }
  if (DRY_RUN) {
    for (const item of queue.slice(0, 60)) {
      console.log('  ' + item.key + '\t' + item.head + '\t出现 ' + item.count + ' 次' + (item.inDefault ? '\t默认册' : ''))
    }
    return
  }

  const startedAt = Date.now()
  const deadline = MAX_MINUTES > 0 ? startedAt + MAX_MINUTES * 60 * 1000 : Infinity
  let done = 0
  let failed = 0
  let skipped = 0
  let neurons = 0
  const itemAttempts = new Map()

  async function generateOne(item) {
    // 单个词头的累计尝试上限：NSFW 误判等会随机失败，
    // 不设上限会让这个词无限重试、饿死后面的队列
    const used = itemAttempts.get(item.key) || 0
    if (used >= MAX_ITEM_ATTEMPTS) return { outcome: 'skip' }
    itemAttempts.set(item.key, used + 1)
    const prompt = promptFor(item.head, item.meaning, item.scene)
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const result =
        provider === 'cloudflare'
          ? await cloudflareGenerate(env, prompt)
          : await minimaxGenerate(item, prompt)
      if (result.quota) return { outcome: 'quota', message: result.message }
      if (result.ok) {
        try {
          await sharp(result.buffer)
            .resize({ width: SIZE, withoutEnlargement: true })
            .webp({ quality: 78 })
            .toFile(join(OUT_DIR, item.key + '.webp'))
          if (result.neurons) neurons += result.neurons
          return { outcome: 'ok' }
        } catch (error) {
          console.log('[' + item.key + '] 转 webp 失败：' + error.message)
        }
      } else {
        console.log('[' + item.key + '] 第 ' + attempt + ' 次失败：' + result.message.slice(0, 180))
        await sleep(DELAY_MS * attempt)
      }
    }
    return { outcome: 'fail' }
  }

  while (queue.length > 0) {
    if (Date.now() > deadline) {
      console.log('运行时长用完（' + MAX_MINUTES + ' 分钟），本次结束。已生成 ' + done + ' 张。')
      break
    }

    const batch = queue.splice(0, queue.length)
    const retry = []
    const processed = new Set()
    let cursor = 0
    let quotaMessage = ''

    async function worker() {
      while (true) {
        const index = cursor
        cursor += 1
        if (index >= batch.length) return
        const item = batch[index]
        const result = await generateOne(item)
        if (result.outcome === 'quota') {
          quotaMessage = result.message
          // 触发限额的那一条没被处理，别弄丢
          return
        }
        processed.add(index)
        if (result.outcome === 'ok') {
          done += 1
        } else if (result.outcome === 'skip') {
          skipped += 1
        } else {
          failed += 1
          retry.push(item)
        }
        await appendFile(PROGRESS_FILE, item.key + ' ' + result.outcome + '\n', 'utf8')
        if ((done + failed) % 20 === 0) {
          console.log(
            '进度 ' + (done + failed) + '/' + (batch.length + done + failed) +
              '（成功 ' + done +
              '，失败 ' + failed +
              '，神经元 ' + neurons.toFixed(0) + '）',
          )
        }
        await sleep(DELAY_MS)
      }
    }

    const workers = []
    for (let i = 0; i < CONCURRENCY; i += 1) workers.push(worker())
    await Promise.all(workers)

    if (quotaMessage) {
      // 没被处理过的（包含触发限额的那一条）放回队列
      for (let i = 0; i < batch.length; i += 1) {
        if (!processed.has(i)) retry.push(batch[i])
      }
      console.log('额度/限额用尽。已生成 ' + done + ' 张，神经元 ' + neurons.toFixed(0) + '。')
      console.log('提示：' + quotaMessage.slice(0, 240))
      if (WAIT_ON_QUOTA_MIN <= 0) {
        await appendFile(PROGRESS_FILE, 'quota-stop done=' + done + '\n', 'utf8')
        break
      }
      if (provider === 'minimax') await settlePendingTasks()
      console.log('等待 ' + WAIT_ON_QUOTA_MIN + ' 分钟后重试…')
      await appendFile(PROGRESS_FILE, 'quota-wait done=' + done + '\n', 'utf8')
      await sleep(WAIT_ON_QUOTA_MIN * 60 * 1000)
    }

    queue.push(...retry)
    if (!quotaMessage && retry.length === 0) break
  }

  console.log('本轮结束：成功 ' + done + '，失败 ' + failed + '，放弃 ' + skipped + '，神经元 ' + neurons.toFixed(0))
  const files = await readdir(OUT_DIR)
  console.log('目录内 webp 总数：' + files.filter((name) => name.endsWith('.webp')).length)
}

main().catch(function (error) {
  console.error(error)
  process.exit(1)
})
