#!/usr/bin/env node
// 插画视觉质检：检测画面里是否出现文字。
// 结果身份 = 规范化相对路径 + 内容哈希 + promptHash；旧版无哈希断点不会被信任。
// 完成但有文字命中时退出 0；上传/判读失败导致未全覆盖时退出 1。
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import {
  DEFAULT_VISION_PROMPT,
  QC_SCHEMA_VERSION,
  atomicWriteJson,
  listImageFiles,
  makeFileEntry,
  manifestHash,
  portablePath,
  readJsonl,
  resultKey,
  sha256Text,
} from '../lib/qc-common.mjs'

const execFileP = promisify(execFile)
const args = process.argv.slice(2)
const opt = (n, d) => {
  const i = args.indexOf('--' + n)
  return i >= 0 && args[i + 1] ? args[i + 1] : d
}

const DIR = opt('dir', '')
const LIMIT = parseInt(opt('limit', '999999'), 10)
const BATCH = parseInt(opt('batch', '8'), 10)
const SHARD = parseInt(opt('shard', '0'), 10)
const SHARDS = Math.max(1, parseInt(opt('shards', '1'), 10))
const OUT = opt('out', '')
const DATA_DIR = opt('data-dir', 'data')
const RUN_ID = opt('run-id', randomUUID())
const PROMPT = opt('prompt', DEFAULT_VISION_PROMPT)
const PROMPT_HASH = sha256Text(PROMPT)
const ENGINE = 'connector__matrix__describe_images'

if (!DIR || !fs.existsSync(DIR)) {
  console.error('need --dir <existing dir>')
  process.exit(2)
}
if (!Number.isInteger(SHARD) || SHARD < 0 || SHARD >= SHARDS) {
  console.error('invalid --shard/--shards')
  process.exit(2)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const ARGS_FILE = path.join(DATA_DIR, '.vision-args-' + process.pid + '.json')
const JSONL = path.join(DATA_DIR, 'qc-shard-' + SHARD + '.jsonl')
process.on('exit', () => {
  try { fs.unlinkSync(ARGS_FILE) } catch {}
});

async function uploadTempUrl(target) {
  // mcode-tools 在 Windows 上是 .cmd shim，必须保留 shell:'cmd.exe'。
  const { stdout } = await execFileP('mcode-tools', ['upload_temp_url', target.abs], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
    shell: 'cmd.exe',
  })
  const up = JSON.parse(stdout)
  if (!up.temp_url) throw new Error('upload response missing temp_url')
  return { url: up.temp_url, mime_type: up.mime_type || 'image/webp' }
}

async function callVision(imageInfo) {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(ARGS_FILE, JSON.stringify({ image_info: imageInfo }), 'utf8')
  const { stdout } = await execFileP(
    'mcode-tools',
    ['connector', 'call', ENGINE, '--args-file', ARGS_FILE],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true, shell: 'cmd.exe' },
  )
  const parsed = JSON.parse(stdout)
  return parsed.results || []
}

async function uploadMany(list) {
  const uploaded = []
  const failures = []
  let index = 0
  async function worker() {
    while (true) {
      const current = index++
      if (current >= list.length) return
      const target = list[current]
      try {
        uploaded.push({ target, info: await uploadTempUrl(target) })
      } catch (error) {
        const message = String((error && (error.stderr || error.stdout)) || (error && error.message) || error)
        console.log('UPLOAD FAIL', target.file, message.slice(0, 160))
        failures.push({ ...target, err: true, errorType: 'upload', error: message.slice(0, 300) })
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, list.length) }, () => worker()))
  return { uploaded, failures }
}

function parseDescription(description) {
  const text = String(description || '')
  const match = text.match(/\{[\s\S]*\}/)
  if (match) {
    try {
      const parsed = JSON.parse(match[0])
      if (typeof parsed.has_text === 'boolean') {
        return { understood: true, hasText: parsed.has_text, text: String(parsed.text || '') }
      }
    } catch {
      // 落到自然语言启发式；仍无法判断时按失败处理，不能默认 clean。
    }
  }
  if (/\b(yes|true)\b/i.test(text) && /text|letter|word|number|digit/i.test(text)) {
    return { understood: true, hasText: true, text: text.slice(0, 120) }
  }
  if (/\b(no|false|without)\b/i.test(text) && /text|letter|word|number|digit/i.test(text)) {
    return { understood: true, hasText: false, text: '' }
  }
  return { understood: false, hasText: false, text: '' }
}

/** 对本批每个输入返回明确结果或 err；不会再把上传失败的文件静默漏掉。 */
async function judge(entries, depth = 0) {
  if (!entries.length) return []
  const { uploaded, failures } = await uploadMany(entries)
  const imageInfo = uploaded.map((item) => ({
    url: item.info.url,
    prompt: PROMPT,
    mime_type: item.info.mime_type,
  }))
  const mapped = uploaded.map((item) => item.target)
  if (!imageInfo.length) return failures

  let response
  try {
    response = await callVision(imageInfo)
  } catch (error) {
    const message = String((error && (error.stderr || error.stdout)) || (error && error.message) || error)
    const rateLimited = /rate limit|too many requests|\b429\b/i.test(message)
    if (rateLimited && depth < 4) {
      await sleep(4000 * (depth + 1))
      return judge(entries, depth + 1)
    }
    if (imageInfo.length > 1) {
      const mid = Math.ceil(entries.length / 2)
      const a = await judge(entries.slice(0, mid), depth + 1)
      const b = await judge(entries.slice(mid), depth + 1)
      return a.concat(b)
    }
    console.log('CALL ERR', entries[0].file, message.slice(0, 160))
    return [
      ...failures,
      ...mapped.map((target) => ({
        ...target,
        err: true,
        errorType: 'judge',
        error: message.slice(0, 300),
      })),
    ]
  }

  if (response.length < imageInfo.length && imageInfo.length > 1) {
    const mid = Math.ceil(entries.length / 2)
    const a = await judge(entries.slice(0, mid), depth + 1)
    const b = await judge(entries.slice(mid), depth + 1)
    return a.concat(b)
  }

  const output = [...failures]
  for (let index = 0; index < mapped.length; index++) {
    const target = mapped[index]
    const result = response[index]
    if (!result || result.success === false) {
      output.push({ ...target, err: true, errorType: 'judge', error: 'empty or unsuccessful vision result' })
      continue
    }
    const parsed = parseDescription(result.description)
    if (!parsed.understood) {
      output.push({ ...target, err: true, errorType: 'parse', error: 'vision response has no explicit text decision' })
      continue
    }
    output.push({ ...target, err: false, hasText: parsed.hasText, text: parsed.text })
  }
  return output
}

async function main() {
  const allFiles = listImageFiles(DIR)
  const selected = allFiles.filter((_, index) => index % SHARDS === SHARD).slice(0, LIMIT)
  const targets = selected.map((abs) => ({ abs, ...makeFileEntry(abs) }))

  // 读取所有分片的新格式成功记录；路径、哈希、prompt 任一不同都必须重判。
  const done = new Map()
  if (fs.existsSync(DATA_DIR)) {
    for (const file of fs.readdirSync(DATA_DIR)) {
      if (!/^qc-shard-\d+\.jsonl$/.test(file)) continue
      for (const record of readJsonl(path.join(DATA_DIR, file))) {
        if (record.schemaVersion !== QC_SCHEMA_VERSION) continue
        if (record.status !== 'clean' && record.status !== 'text') continue
        if (!record.file || !record.hash || record.promptHash !== PROMPT_HASH) continue
        done.set(resultKey(record.file, record.hash, record.promptHash), record)
      }
    }
  }

  const latest = new Map()
  const todo = []
  for (const target of targets) {
    const key = resultKey(target.file, target.hash, PROMPT_HASH)
    const previous = done.get(key)
    if (previous) latest.set(target.file, previous)
    else todo.push(target)
  }
  console.log(
    'shard ' + SHARD + '/' + SHARDS + ' 本片 ' + targets.length + ' 张，缓存 ' +
    (targets.length - todo.length) + ' 张，待判读 ' + todo.length + ' 张',
  )

  let judgedThisRun = 0
  const unresolved = []
  fs.mkdirSync(DATA_DIR, { recursive: true })
  const outStream = fs.createWriteStream(JSONL, { flags: 'a' })

  for (let index = 0; index < todo.length; index += BATCH_SAFE) {
    const chunk = todo.slice(index, index + BATCH_SAFE)
    let results
    try {
      results = await judge(chunk)
    } catch (error) {
      const message = String((error && error.message) || error)
      console.log('BATCH ERR', message.slice(0, 200))
      results = chunk.map((target) => ({ ...target, err: true, errorType: 'batch', error: message.slice(0, 300) }))
      await sleep(1000)
    }
    for (const result of results) {
      const target = chunk.find((item) => item.file === result.file) || result
      if (result.err) {
        unresolved.push({ file: result.file, errorType: result.errorType || 'judge', error: result.error })
        continue
      }
      judgedThisRun++
      const status = result.hasText ? 'text' : 'clean'
      const record = {
        schemaVersion: QC_SCHEMA_VERSION,
        runId: RUN_ID,
        file: target.file,
        hash: target.hash,
        promptHash: PROMPT_HASH,
        status,
        hasText: !!result.hasText,
        text: result.text || '',
        engine: ENGINE,
        judgedAt: new Date().toISOString(),
      }
      outStream.write(JSON.stringify(record) + '\n')
      latest.set(target.file, record)
      if (result.hasText) {
        console.log('TEXT', path.basename(target.file), JSON.stringify(result.text).slice(0, 140))
      } else {
        console.log('clean', path.basename(target.file))
      }
    }
    if ((index / BATCH_SAFE) % 20 === 0) {
      console.log('...progress ' + (index + chunk.length) + '/' + todo.length)
    }
  }

  await new Promise((resolve, reject) => {
    outStream.end(resolve)
    outStream.on('error', reject)
  })

  const results = targets.map((target) => {
    const record = latest.get(target.file)
    if (record) return record
    const failure = unresolved.find((item) => item.file === target.file)
    return {
      file: target.file,
      hash: target.hash,
      status: 'unresolved',
      errorType: failure?.errorType || 'missing',
      error: failure?.error || 'no successful judgement',
    }
  })
  const checked = results.filter((item) => item.status === 'clean' || item.status === 'text').length
  const failed = targets.length - checked
  const hits = results
    .filter((item) => item.status === 'text')
    .map((item) => ({ file: item.file, hash: item.hash, text: item.text || '' }))
  const report = {
    schemaVersion: QC_SCHEMA_VERSION,
    runId: RUN_ID,
    generatedAt: new Date().toISOString(),
    dir: portablePath(DIR),
    engine: ENGINE,
    promptHash: PROMPT_HASH,
    inputHash: manifestHash(targets),
    shard: SHARD,
    shards: SHARDS,
    total: targets.length,
    submitted: todo.length,
    judgedThisRun,
    cached: targets.length - todo.length,
    checked,
    failed,
    uploadFailed: unresolved.filter((item) => item.errorType === 'upload').length,
    judgeFailed: unresolved.filter((item) => item.errorType !== 'upload').length,
    complete: failed === 0,
    hits,
    unresolved,
    results,
  }
  if (OUT) atomicWriteJson(OUT, report)
  console.log(
    'shard ' + SHARD + ' done checked=' + checked + ' failed=' + failed +
    ' withText=' + hits.length + ' judgedThisRun=' + judgedThisRun,
  )
  process.exitCode = failed === 0 ? 0 : 1
}

const BATCH_SAFE = Math.max(1, Math.min(BATCH, 8))
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
