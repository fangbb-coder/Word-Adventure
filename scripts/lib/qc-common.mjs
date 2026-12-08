import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const QC_SCHEMA_VERSION = 2
export const DEFAULT_VISION_PROMPT =
  'Look at this picture for a children flashcards app. Does it contain ANY text, letters, words, numbers, digits, captions, watermarks, logos, signatures or UI elements anywhere in the image, including small or faint text in the corners or on objects? Answer with JSON only: {"has_text": true or false, "text": "<the text you can read, empty string if none>"}'

export function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

export function sha256Text(text) {
  return crypto.createHash('sha256').update(text).digest('hex')
}

/** 统一使用相对当前工作目录的正斜杠路径，避免不同分片/平台写法不一致。 */
export function portablePath(file) {
  return path.relative(process.cwd(), path.resolve(file)).split(path.sep).join('/')
}

export function makeFileEntry(file) {
  return { file: portablePath(file), hash: sha256File(file) }
}

export function manifestHash(entries) {
  const canonical = [...entries]
    .map((entry) => ({ file: entry.file, hash: entry.hash }))
    .sort((a, b) => a.file.localeCompare(b.file))
  return sha256Text(JSON.stringify(canonical))
}

export function resultKey(file, hash, promptHash) {
  return JSON.stringify([file, hash, promptHash])
}

export function listImageFiles(dir) {
  const exts = new Set(['.webp', '.png', '.jpg', '.jpeg'])
  return fs
    .readdirSync(dir)
    .filter((name) => exts.has(path.extname(name).toLowerCase()))
    .sort()
    .map((name) => path.resolve(dir, name))
}

export function atomicWriteText(file, text) {
  const resolved = path.resolve(file)
  fs.mkdirSync(path.dirname(resolved), { recursive: true })
  const temp = resolved + '.tmp-' + process.pid + '-' + crypto.randomUUID()
  fs.writeFileSync(temp, text, 'utf8')
  fs.renameSync(temp, resolved)
}

export function atomicWriteJson(file, value) {
  atomicWriteText(file, JSON.stringify(value, null, 2) + '\n')
}

export function readJsonl(file) {
  const records = []
  const text = fs.readFileSync(file, 'utf8')
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    try {
      records.push(JSON.parse(line))
    } catch {
      // 损坏行不能作为 clean 证据；调用方只会采用结构完整的新记录。
    }
  }
  return records
}

/**
 * 完整报告才可驱动删除/恢复。除了 inputHash，还逐项核对 results，
 * 防止手工改了 checked/complete 或 hits 与当前文件不一致。
 */
export function validateCompleteReport(report, entries, promptHash) {
  if (!report || report.schemaVersion !== QC_SCHEMA_VERSION) {
    return { ok: false, reason: '报告 schema 过旧或缺失，请重新运行完整质检' }
  }
  if (report.complete !== true || report.failed !== 0) {
    return { ok: false, reason: '质检未完整覆盖输入文件，不能据此删除或恢复' }
  }
  if (!report.runId || !Number.isFinite(Date.parse(report.generatedAt || ''))) {
    return { ok: false, reason: '报告缺少 runId/generatedAt' }
  }
  if (report.promptHash !== promptHash) {
    return { ok: false, reason: '报告使用的判读提示词与本次校验不一致' }
  }
  if (report.inputHash !== manifestHash(entries)) {
    return { ok: false, reason: '报告 inputHash 与当前文件内容或目录不一致，请重新质检' }
  }
  if (!Array.isArray(report.results)) {
    return { ok: false, reason: '报告缺少逐文件 results 白名单' }
  }
  if (report.results.length !== entries.length) {
    return { ok: false, reason: 'results 数量与当前输入文件数不一致' }
  }
  const byFile = new Map(report.results.map((item) => [item.file, item]))
  if (byFile.size !== report.results.length) {
    return { ok: false, reason: '报告包含重复的 file 结果' }
  }
  for (const entry of entries) {
    const result = byFile.get(entry.file)
    if (!result || result.hash !== entry.hash) {
      return { ok: false, reason: '报告缺少当前文件的有效判定：' + entry.file }
    }
    if (result.status !== 'clean' && result.status !== 'text') {
      return { ok: false, reason: '文件没有明确 clean/text 判定：' + entry.file }
    }
  }
  if (report.checked !== entries.length) {
    return { ok: false, reason: 'checked 数量与当前输入不一致' }
  }
  return { ok: true }
}
