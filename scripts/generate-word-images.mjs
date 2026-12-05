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
 * 计费：每张图消耗一次生图额度。批量跑之前先确认账户额度，
 *   额度不足时接口返回 err_code 402，本脚本会停下来并提示，不会空转。
 *
 * 用法：
 *   node scripts/generate-word-images.mjs              # 续跑：跳过已生成的词
 *   node scripts/generate-word-images.mjs --limit 20   # 只跑前 20 个（试水）
 *   node scripts/generate-word-images.mjs --start 100  # 从第 100 个开始
 *   node scripts/generate-word-images.mjs --only apple # 只跑指定词头
 *   node scripts/generate-word-images.mjs --dry-run    # 只列出待生成清单，不调用接口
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
const TOOL = 'connector__matrix__generate_image'

const DELAY_MS = Number(process.env.IMAGE_DELAY_MS ?? 1200)
const MAX_ATTEMPTS = 3
const SIZE = 512
const CALL_TIMEOUT_MS = Number(process.env.IMAGE_CALL_TIMEOUT_MS ?? 120000)

const args = process.argv.slice(2)
function flag(name) {
  const index = args.indexOf(name)
  return index > 0 ? args[index + 1] : ''
}
const LIMIT = Number(flag('--limit') || 0)
const START = Number(flag('--start') || 0)
const ONLY = (flag('--only') || '').toLowerCase()
const DRY_RUN = args.includes('--dry-run')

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
 * 调用连接器生图。
 * 注意：连接器失败时进程退出码仍是 0，真实结果在 stdout 的 JSON 里
 * （err_code / total_success / success_items），必须解析 JSON 判断，不能只看退出码。
 */
function callConnector(argsFile, cwd) {
  return new Promise((resolve) => {
  // 用单条命令串而不是参数数组：参数数组配合 shell:true 会触发 DEP0190 告警
  const command = 'mcode-tools connector call ' + TOOL + ' --args-file "' + argsFile + '"'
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

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  await rm(TMP_DIR, { recursive: true, force: true })
  await mkdir(TMP_DIR, { recursive: true })

  const heads = await loadHeads()
  let todo = heads
  if (ONLY) {
    todo = heads.filter((item) => item.key === canonicalKey(ONLY))
  } else {
    if (START > 0) todo = todo.slice(START)
    if (LIMIT > 0) todo = todo.slice(0, LIMIT)
  }

  const pending = []
  for (const item of todo) {
    const target = join(OUT_DIR, item.key + '.webp')
    try {
      const info = await stat(target)
      if (info.size > 0) continue
    } catch {
      /* 不存在则待生成 */
    }
    pending.push(item)
  }

  console.log('词头总数：' + heads.length)
  console.log('本次待生成：' + pending.length)
  if (pending.length === 0) {
    console.log('全部已生成，无需处理')
    return
  }
  if (DRY_RUN) {
    for (const item of pending) console.log('  ' + item.key + '\t' + item.head)
    return
  }

  let done = 0
  let failed = 0
  for (const item of pending) {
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

    let ok = false
    for (let attempt = 1; attempt <= MAX_ATTEMPTS && !ok; attempt += 1) {
      const result = await callConnector(argsFile, TMP_DIR)
      if (result.quota) {
        console.log('额度不足，停止。已生成 ' + done + ' 张。')
        console.log('提示：' + result.message.slice(0, 200))
        console.log('剩余 ' + (pending.length - done) + ' 张待续跑，额度恢复后重跑本脚本即可。')
        await appendFile(PROGRESS_FILE, 'quota-stop ' + item.key + ' done=' + done + '\n', 'utf8')
        return
      }
      if (result.ok) {
        const downloaded = join(TMP_DIR, result.fileName || item.key + '.jpg')
        try {
          await sharp(downloaded)
            .resize({ width: SIZE, withoutEnlargement: true })
            .webp({ quality: 78 })
            .toFile(join(OUT_DIR, item.key + '.webp'))
          ok = true
          await rm(downloaded, { force: true })
        } catch (error) {
          console.log('[' + item.key + '] 文件未落盘：' + error.message)
        }
      } else {
        console.log('[' + item.key + '] 第 ' + attempt + ' 次失败：' + result.message.slice(0, 160))
        await sleep(DELAY_MS * attempt)
      }
    }

    if (ok) {
      done += 1
    } else {
      failed += 1
    }
    await appendFile(PROGRESS_FILE, item.key + ' ' + (ok ? 'ok' : 'fail') + '\n', 'utf8')
    if (done % 10 === 0) {
      console.log('进度 ' + done + '/' + pending.length + '（失败 ' + failed + '）')
    }
    await sleep(DELAY_MS)
  }

  console.log('完成：成功 ' + done + '，失败 ' + failed)
  const files = await readdir(OUT_DIR)
  console.log('目录内 webp 总数：' + files.filter((name) => name.endsWith('.webp')).length)
}

main().catch(function (error) {
  console.error(error)
  process.exit(1)
})
