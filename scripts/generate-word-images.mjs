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
 * 依赖：mcode-tools CLI（连接器生图）、sharp（转 webp）
 *
 * 计费与额度：每张图消耗一次生图额度，接口会先预留 100 credits 再按实际用量计费。
 *   账户余额不足时接口返回 err_code: 402。
 *   另有历史挂起的生成任务会占住 credits——它要等账户有余额时再次查询结果才会结算并释放。
 *   脚本把这类任务列在 PENDING_TASKS 里，额度不足时会先尝试结算再等待重试。
 *
 * 用法：
 *   node scripts/generate-word-images.mjs                                  # 跑一轮，额度不足就停
 *   node scripts/generate-word-images.mjs --wait-on-quota 10 --max-minutes 720  # 守护模式：额度不足就等 10 分钟再续
 *   node scripts/generate-word-images.mjs --limit 20                       # 只跑前 20 个（试水）
 *   node scripts/generate-word-images.mjs --start 100                      # 从第 100 个开始
 *   node scripts/generate-word-images.mjs --only apple                     # 只跑指定词头
 *   node scripts/generate-word-images.mjs --dry-run                        # 只列清单，不调接口
 *   node scripts/generate-word-images.mjs --concurrency 3                 # 并发（每次调用都要起一次 CLI）
 */
import { spawn } from 'node:child_process'
import { appendFile, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC =
  process.env.WORDS_SRC ??
  'D:/程序/07-ai-poc/Textbooks_download/教学资料/英语单词素材包/words.jsonl'
const OUT_DIR = join(ROOT, 'public/assets/words-gen')
const PROGRESS_FILE = join(OUT_DIR, '.image-progress.log')
const TMP_DIR = join(tmpdir(), 'wa-image-gen')
const IMAGE_TOOL = 'connector__matrix__generate_image'
const VIDEO_QUERY_TOOL = 'connector__matrix__query_video_generation'

/**
 * 历史挂起的生成任务：占用着 credits，必须在余额充足时再次查询结果才会结算并释放。
 * （2026-12-05 实测：MiniMax-H3 视频任务，已生成成功但结果被扣费挡住）
 */
const PENDING_TASKS = [
  { task_id: '434870550282654', model: 'MiniMax-H3' },
]

const DELAY_MS = Number(process.env.IMAGE_DELAY_MS ?? 1200)
const MAX_ATTEMPTS = 3
const SIZE = 512
const CALL_TIMEOUT_MS = Number(process.env.IMAGE_CALL_TIMEOUT_MS ?? 120000)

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
/** 并发数：每次调用都要起一次 CLI，开销不小 */
const CONCURRENCY = Math.max(1, Number(flag('--concurrency') || process.env.IMAGE_CONCURRENCY || 1))
/** 额度不足时等多少分钟再重试（0 = 直接停） */
const WAIT_ON_QUOTA_MIN = Number(flag('--wait-on-quota') || 0)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 规范化词头键：小写 + 去掉所有非字母字符（与音频脚本、素材包索引一致） */
function canonicalKey(head) {
  return head.toLowerCase().replace(/[^a-z]/g, '')
}

/** 生图提示词：统一绘本风格，不出现文字，避免模型把单词画到画面里 */
function promptFor(head, meaning) {
  const hint = meaning ? meaning.split(/[；;，,、（(]/)[0].slice(0, 16) : ''
  return (
    'A children\'s picture-book illustration of "' +
    head +
    '". ' +
    'Plain flat vector style, soft rounded shapes, bright cheerful colours, ' +
    'clean white background, single centred subject, friendly and safe for kids. ' +
    (hint ? 'The subject means: ' + hint + '. ' : '') +
    'Absolutely no text, no letters, no words, no writing, no watermark, no logo.'
  )
}

/** 读出全部词头（同一规范化键只保留首次出现的写法与释义） */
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
    if (!key || map.has(key)) continue
    map.set(key, { key, head, meaning: String(entry['中文释义'] || '') })
  }
  return [...map.values()]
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

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  await rm(TMP_DIR, { recursive: true, force: true })
  await mkdir(TMP_DIR, { recursive: true })

  const heads = await loadHeads()
  let scope = heads
  if (ONLY) {
    scope = heads.filter((item) => item.key === canonicalKey(ONLY))
  } else {
    if (START > 0) scope = scope.slice(START)
    if (LIMIT > 0) scope = scope.slice(0, LIMIT)
  }

  const queue = []
  for (const item of scope) {
    try {
      const info = await stat(join(OUT_DIR, item.key + '.webp'))
      if (info.size > 0) continue
    } catch {
      /* 不存在则待生成 */
    }
    queue.push(item)
  }

  console.log('词头总数：' + heads.length)
  console.log(
    '本次待生成：' + queue.length +
      '（并发 ' + CONCURRENCY +
      '，时限 ' + (MAX_MINUTES || '不限') +
      ' 分钟，额度不足等待 ' + (WAIT_ON_QUOTA_MIN || '不停') + ' 分钟）',
  )
  if (queue.length === 0) {
    console.log('全部已生成，无需处理')
    return
  }
  if (DRY_RUN) {
    for (const item of queue) console.log('  ' + item.key + '\t' + item.head)
    return
  }

  const startedAt = Date.now()
  const deadline = MAX_MINUTES > 0 ? startedAt + MAX_MINUTES * 60 * 1000 : Infinity
  let done = 0
  let failed = 0
  let quotaHits = 0

  /** 单个词头：生成 + 转 webp */
  async function generateOne(item) {
    const argsFile = join(TMP_DIR, item.key + '.args.json')
    await writeFile(
      argsFile,
      JSON.stringify({
        requests: [
          {
            prompt: promptFor(item.head, item.meaning),
            aspect_ratio: '1:1',
            area: '1K',
            output_format: 'jpeg',
            output_file: item.key + '.jpg',
          },
        ],
      }),
      'utf8',
    )

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const result = await callConnector(IMAGE_TOOL, argsFile, TMP_DIR)
      if (result.quota) return { outcome: 'quota', message: result.message }
      if (result.ok) {
        const downloaded = join(TMP_DIR, result.fileName || item.key + '.jpg')
        try {
          await sharp(downloaded)
            .resize({ width: SIZE, withoutEnlargement: true })
            .webp({ quality: 78 })
            .toFile(join(OUT_DIR, item.key + '.webp'))
          await rm(downloaded, { force: true })
          return { outcome: 'ok' }
        } catch (error) {
          console.log('[' + item.key + '] 文件未落盘：' + error.message)
        }
      } else {
        console.log('[' + item.key + '] 第 ' + attempt + ' 次失败：' + result.message.slice(0, 160))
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
          return
        }
        if (result.outcome === 'ok') {
          done += 1
        } else {
          failed += 1
          retry.push(item)
        }
        await appendFile(PROGRESS_FILE, item.key + ' ' + result.outcome + '\n', 'utf8')
        if ((done + failed) % 10 === 0) {
          console.log(
            '进度 ' + (done + failed) + '/' + (batch.length + done + failed) +
              '（成功 ' + done + '，失败 ' + failed + '）',
          )
        }
        await sleep(DELAY_MS)
      }
    }

    const workers = []
    for (let i = 0; i < CONCURRENCY; i += 1) workers.push(worker())
    await Promise.all(workers)

    if (quotaMessage) {
      quotaHits += 1
      // 未处理的词条退回队列，稍后重试
      for (const item of batch.slice(cursor)) retry.push(item)
      console.log('额度不足。已生成 ' + done + ' 张。')
      console.log('提示：' + quotaMessage.slice(0, 240))
      if (WAIT_ON_QUOTA_MIN <= 0) {
        await appendFile(PROGRESS_FILE, 'quota-stop done=' + done + '\n', 'utf8')
        break
      }
      await settlePendingTasks()
      console.log('等待 ' + WAIT_ON_QUOTA_MIN + ' 分钟后重试…')
      await appendFile(PROGRESS_FILE, 'quota-wait done=' + done + '\n', 'utf8')
      await sleep(WAIT_ON_QUOTA_MIN * 60 * 1000)
    }

    queue.push(...retry)
    if (!quotaMessage && retry.length === 0) break
    if (quotaHits > 20) {
      console.log('连续多次额度不足，停止。')
      break
    }
  }

  console.log('本轮结束：成功 ' + done + '，失败 ' + failed)
  const files = await readdir(OUT_DIR)
  console.log('目录内 webp 总数：' + files.filter((name) => name.endsWith('.webp')).length)
}

main().catch(function (error) {
  console.error(error)
  process.exit(1)
})
