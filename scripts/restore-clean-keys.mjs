#!/usr/bin/env node
// 只恢复完整质检报告中明确 clean、且 SHA-256 与隔离文件一致的图片。
// 默认 dry-run；只有 --apply 才复制回 public/assets/words-gen。
// 示例：
//   node scripts/vision-qc.mjs --dir data/quarantine-text --out data/quarantine-qc.json
//   node scripts/restore-clean-keys.mjs --report data/quarantine-qc.json            # 先预演
//   node scripts/restore-clean-keys.mjs --report data/quarantine-qc.json --apply
import fs from 'node:fs'
import path from 'node:path'
import {
  DEFAULT_VISION_PROMPT,
  listImageFiles,
  makeFileEntry,
  sha256Text,
  validateCompleteReport,
} from './lib/qc-common.mjs'

const args = process.argv.slice(2)
const opt = (n, d) => {
  const i = args.indexOf('--' + n)
  return i >= 0 && args[i + 1] ? args[i + 1] : d
}
const APPLY = args.includes('--apply')
const REPORT = opt('report', 'data/quarantine-qc.json')
const DIR = opt('dir', 'public/assets/words-gen')
const QUAR = opt('quar', 'data/quarantine-text')
const PROMPT = opt('prompt', DEFAULT_VISION_PROMPT)

function main() {
  if (args.includes('--bad-from-log')) {
    throw new Error('按“未出现在 bad 日志”恢复不安全，已移除；请使用 --report 的明确 clean 白名单')
  }
  if (!fs.existsSync(REPORT)) throw new Error('缺少 clean 质检报告：' + REPORT)
  if (!fs.existsSync(QUAR)) throw new Error('缺少隔离目录：' + QUAR)
  const report = JSON.parse(fs.readFileSync(REPORT, 'utf8'))
  if (path.resolve(report.dir || '') !== path.resolve(QUAR)) {
    throw new Error('报告不是针对隔离目录 ' + QUAR + ' 的判定')
  }
  const entries = listImageFiles(QUAR).map((abs) => ({ abs, ...makeFileEntry(abs) }))
  const promptHash = sha256Text(PROMPT)
  const valid = validateCompleteReport(report, entries, promptHash)
  if (!valid.ok) throw new Error(valid.reason)

  const byFile = new Map(entries.map((entry) => [entry.file, entry]))
  const clean = report.results.filter((item) => item.status === 'clean' && item.file.endsWith('.webp'))
  let restored = 0
  let skipped = 0
  const failures = []
  for (const item of clean) {
    const entry = byFile.get(item.file)
    if (!entry) { failures.push('报告路径不属于隔离目录：' + item.file); continue }
    const base = path.basename(entry.abs)
    const destination = path.join(DIR, base)
    if (fs.existsSync(destination)) { skipped++; continue }
    if (!APPLY) {
      console.log('WOULD RESTORE', base)
      continue
    }
    try {
      fs.mkdirSync(DIR, { recursive: true })
      fs.copyFileSync(entry.abs, destination)
      restored++
      console.log('RESTORED', base)
    } catch (error) {
      failures.push(base + ': ' + String((error && error.message) || error))
    }
  }
  const kept = entries.length - clean.length
  console.log('restored=' + restored + ' skippedExisting=' + skipped + ' keptForRegen=' + kept +
    (APPLY ? ' (APPLY)' : ' (dry-run)'))
  if (failures.length) throw new Error(failures.join('; '))
}

try {
  main()
} catch (error) {
  console.error('RESTORE ABORTED:', error.message || error)
  process.exit(1)
}
