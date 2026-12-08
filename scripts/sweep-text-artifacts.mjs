#!/usr/bin/env node
// 文字伪影清扫：只删除“完整 QC 报告明确判为 text”的当前哈希图片。
// 默认 dry-run：不删图、不建隔离目录、不写 removed 清单、不改 JSONL，也不写合并报告。
// --apply 才执行；删除前复制并复核隔离文件哈希，历史 removed 清单采用追加而非覆盖。
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  DEFAULT_VISION_PROMPT,
  atomicWriteJson,
  atomicWriteText,
  listImageFiles,
  makeFileEntry,
  readJsonl,
  resultKey,
  sha256Text,
  sha256File,
  validateCompleteReport,
} from './lib/qc-common.mjs'
import { buildQcReport } from './lib/qc-merge.mjs'

const args = process.argv.slice(2)
const opt = (n, d) => {
  const i = args.indexOf('--' + n)
  return i >= 0 && args[i + 1] ? args[i + 1] : d
}
const APPLY = args.includes('--apply')
const RUN_QC = args.includes('--run-qc')
const FROM_REPORT = args.includes('--from-report')
const WRITE_REPORT = args.includes('--write-report')
const OUT = opt('out', 'data/text-artifacts.json')
const DIR = opt('dir', 'public/assets/words-gen')
const QUAR = opt('quar', 'data/quarantine-text')
const QC_DIR = opt('qc-dir', 'data')
const REMOVED_OUT = opt('removed-out', 'data/text-artifacts-removed.json')
const PROMPT = opt('prompt', DEFAULT_VISION_PROMPT)
const PROMPT_HASH = sha256Text(PROMPT)

function ignoreMissing(error) {
  if (error && error.code === 'ENOENT') return
  throw error
}

function readPreviousRemoved() {
  if (!fs.existsSync(REMOVED_OUT)) return []
  const parsed = JSON.parse(fs.readFileSync(REMOVED_OUT, 'utf8'))
  if (!Array.isArray(parsed)) throw new Error('历史 removed 清单不是数组，拒绝覆盖：' + REMOVED_OUT)
  return parsed
}

function quarantinePath(base, hash) {
  const extension = path.extname(base)
  const stem = base.slice(0, base.length - extension.length)
  let target = path.join(QUAR, base)
  if (fs.existsSync(target)) {
    if (sha256File(target) === hash) return target
    target = path.join(QUAR, stem + '-' + hash.slice(0, 12) + extension)
  }
  if (fs.existsSync(target) && sha256File(target) !== hash) {
    target = path.join(QUAR, stem + '-' + hash.slice(0, 12) + '-' + process.pid + extension)
  }
  return target
}

async function main() {
  if (!fs.existsSync(DIR)) throw new Error('no words-gen dir: ' + DIR)
  const runId = randomUUID()
  let report

  if (RUN_QC) {
    console.log('running vision QC over ' + DIR)
    try { fs.unlinkSync(OUT) } catch (error) { ignoreMissing(error) }
    execFileSync(process.execPath, [
      'scripts/vision-qc.mjs', '--dir', DIR, '--out', OUT, '--batch', '8',
      '--run-id', runId, '--data-dir', QC_DIR, '--prompt', PROMPT,
    ], { stdio: 'inherit', windowsHide: true })
    report = JSON.parse(fs.readFileSync(OUT, 'utf8'))
    if (report.runId !== runId) throw new Error('QC 报告不是本次运行生成，拒绝使用旧报告')
  } else if (FROM_REPORT) {
    report = JSON.parse(fs.readFileSync(OUT, 'utf8'))
  } else {
    // 普通 dry-run 只在内存中合并，避免更新报告文件。
    report = buildQcReport({ dir: DIR, dataDir: QC_DIR, prompt: PROMPT })
    if (WRITE_REPORT) atomicWriteJson(OUT, report)
  }

  if (path.resolve(report.dir || '') !== path.resolve(DIR)) {
    throw new Error('QC 报告目录与当前 DIR 不一致')
  }

  const entries = listImageFiles(DIR).map((abs) => ({ abs, ...makeFileEntry(abs) }))
  const valid = validateCompleteReport(report, entries, PROMPT_HASH)
  if (!valid.ok) throw new Error(valid.reason)

  const previousRemoved = APPLY ? readPreviousRemoved() : []
  const byFile = new Map(entries.map((entry) => [entry.file, entry]))
  const hits = report.results.filter((item) => item.status === 'text' && item.file.endsWith('.webp'))
  console.log(
    '\nchecked=' + report.checked + '/' + entries.length + '  withText=' + hits.length +
    (APPLY ? '  (APPLY: 删除命中图)' : '  (dry-run，不修改文件)'),
  )

  const removed = []
  const failures = []
  for (const hit of hits) {
    const entry = byFile.get(hit.file)
    if (!entry) { failures.push('报告路径不属于当前目录：' + hit.file); continue }
    const base = path.basename(entry.abs)
    const key = base.replace(/\.webp$/, '')
    if (!APPLY) {
      console.log('WOULD REMOVE', key, JSON.stringify(hit.text).slice(0, 100))
      continue
    }
    try {
      fs.mkdirSync(QUAR, { recursive: true })
      const bak = quarantinePath(base, entry.hash)
      if (!fs.existsSync(bak) || sha256File(bak) !== entry.hash) {
        fs.copyFileSync(entry.abs, bak)
      }
      if (sha256File(bak) !== entry.hash) throw new Error('隔离副本哈希不一致，未删除源文件')
      fs.unlinkSync(entry.abs)
      removed.push({
        key,
        file: base,
        path: entry.file,
        hash: entry.hash,
        text: hit.text || '',
        quarantine: path.relative(process.cwd(), bak).split(path.sep).join('/'),
        removedAt: new Date().toISOString(),
      })
      console.log('REMOVED', key, JSON.stringify(hit.text).slice(0, 100))
    } catch (error) {
      const message = String((error && error.message) || error)
      failures.push(base + ': ' + message)
      console.log('REMOVE FAIL', base, message.slice(0, 120))
    }
  }

  if (APPLY && removed.length) {
    atomicWriteJson(REMOVED_OUT, previousRemoved.concat(removed))
    // 只摘除“已删除路径 + 原内容哈希”的记录；dry-run 完全不碰断点。
    const gone = new Set(removed.map((item) => resultKey(item.path, item.hash, PROMPT_HASH)))
    for (const file of fs.readdirSync(QC_DIR)) {
      if (!/^qc-shard-\d+\.jsonl$/.test(file)) continue
      const p = path.join(QC_DIR, file)
      const records = readJsonl(p)
      const keep = records.filter((record) => {
        if (!record.file || !record.hash || record.promptHash !== PROMPT_HASH) return true
        return !gone.has(resultKey(record.file, record.hash, PROMPT_HASH))
      })
      atomicWriteText(p, keep.map((record) => JSON.stringify(record)).join('\n') + (keep.length ? '\n' : ''))
    }
    console.log('已追加 removed 清单并摘除 ' + removed.length + ' 条对应断点记录')
  }

  console.log('\nremoved=' + removed.length + (APPLY ? ' (quarantine: ' + QUAR + ')' : ' (dry-run)'))
  if (failures.length) throw new Error(failures.length + ' 个文件删除失败：' + failures[0])
}

main().catch((error) => {
  console.error('SWEEP ABORTED:', error.message || error)
  process.exit(1)
})
