#!/usr/bin/env node
// 分片并行质检：任一子进程失败都会传播为非 0；最后统一合并并写机器可读汇总。
// 用法: node scripts/run-qc-shards.mjs [--shards 6] [--batch 8] [--dir public/assets/words-gen] [--fresh]
import { spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync, readdirSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { atomicWriteJson, DEFAULT_VISION_PROMPT } from './lib/qc-common.mjs'

const args = process.argv.slice(2)
const opt = (n, d) => {
  const i = args.indexOf('--' + n)
  return i >= 0 && args[i + 1] ? args[i + 1] : d
}
const SHARDS = Math.max(1, parseInt(opt('shards', '6'), 10))
const BATCH = opt('batch', '8')
const DIR = opt('dir', 'public/assets/words-gen')
const RUN_ID = opt('run-id', randomUUID())
const PROMPT = opt('prompt', DEFAULT_VISION_PROMPT)

mkdirSync('data', { recursive: true })
if (args.includes('--fresh')) {
  for (const file of readdirSync('data')) {
    if (!/^qc-shard-\d+\.jsonl$/.test(file) && !/^qc-shard-\d+\.report\.json$/.test(file)) continue
    try { unlinkSync('data/' + file) } catch (error) { if (error.code !== 'ENOENT') throw error }
  }
}
// 新一轮开始即移除旧合并报告；即使启动器中途崩溃，也不会把旧报告当成本轮结果。
try { unlinkSync('data/text-artifacts.json') } catch (error) { if (error.code !== 'ENOENT') throw error }

const log = openSync('qc-run.log', 'w')
const children = []
for (let i = 0; i < SHARDS; i++) {
  const child = spawn(process.execPath, [
    'scripts/vision-qc.mjs',
    '--dir', DIR,
    '--batch', BATCH,
    '--shard', String(i),
    '--shards', String(SHARDS),
    '--run-id', RUN_ID,
    '--out', 'data/qc-shard-' + i + '.report.json',
    '--data-dir', 'data',
    '--prompt', PROMPT,
  ], { cwd: process.cwd(), windowsHide: true, stdio: ['ignore', log, log] })
  children.push(child)
  console.log('shard', i, 'pid', child.pid)
}

function exitCode(child) {
  return new Promise((resolve) => {
    child.on('error', () => resolve(1))
    child.on('exit', (code) => resolve(typeof code === 'number' ? code : 1))
  })
}
const exitCodes = await Promise.all(children.map(exitCode))
closeSync(log)
console.log('all shards exited', JSON.stringify(exitCodes))

const merge = spawn(process.execPath, [
  'scripts/vision-qc-merge.mjs',
  '--dir', DIR,
  '--out', 'data/text-artifacts.json',
  '--run-id', RUN_ID,
  '--data-dir', 'data',
  '--prompt', PROMPT,
], { cwd: process.cwd(), windowsHide: true, stdio: 'inherit' })
const mergeExitCode = await exitCode(merge)
const complete = exitCodes.every((code) => code === 0) && mergeExitCode === 0
const summary = {
  runId: RUN_ID,
  generatedAt: new Date().toISOString(),
  dir: DIR,
  shards: SHARDS,
  exitCodes,
  mergeExitCode,
  complete,
}
atomicWriteJson('data/qc-run-summary.json', summary)
console.log('QC complete=' + complete + ' runId=' + RUN_ID)
if (!complete) process.exitCode = 1
