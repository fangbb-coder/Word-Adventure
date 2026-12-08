#!/usr/bin/env node
// 合并新格式 QC JSONL -> 可校验的完整报告 data/text-artifacts.json。
// 只按当前目录中的“路径 + 内容哈希 + promptHash”采用明确 clean/text 记录；
// 任一当前文件缺少有效判定时 complete=false 且退出 1。
import { randomUUID } from 'node:crypto'
import {
  DEFAULT_VISION_PROMPT,
  atomicWriteJson,
} from '../lib/qc-common.mjs'
import { buildQcReport } from '../lib/qc-merge.mjs'

const args = process.argv.slice(2)
const opt = (n, d) => {
  const i = args.indexOf('--' + n)
  return i >= 0 && args[i + 1] ? args[i + 1] : d
}
const DIR = opt('dir', 'public/assets/words-gen')
const OUT = opt('out', 'data/text-artifacts.json')
const RUN_ID = opt('run-id', randomUUID())
const PROMPT = opt('prompt', DEFAULT_VISION_PROMPT)
const DATA_DIR = opt('data-dir', 'data')

const report = buildQcReport({ dir: DIR, dataDir: DATA_DIR, prompt: PROMPT, runId: RUN_ID })
atomicWriteJson(OUT, report)
console.log(
  'shards=' + report.shards + ' checked=' + report.checked + '/' + report.total +
  ' withText=' + report.hits.length + ' failed=' + report.failed + ' complete=' + report.complete,
)
if (report.failed > 0) {
  console.error('有 ' + report.failed + ' 张图片没有与当前内容哈希匹配的明确判定；报告不能用于删除/恢复。')
  process.exitCode = 1
}
