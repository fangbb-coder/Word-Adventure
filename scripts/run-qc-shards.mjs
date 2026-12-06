#!/usr/bin/env node
// 分片并行质检启动器：spawn N 个 vision-qc 分片，输出合并到 qc-run.log
// 用法: node scripts/run-qc-shards.mjs [--shards 6] [--batch 8] [--dir public/assets/words-gen]
import { spawn } from 'node:child_process'
import { openSync, readdirSync, unlinkSync, existsSync } from 'node:fs'

const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d }
const SHARDS = parseInt(opt('shards', '6'), 10)
const BATCH = opt('batch', '8')
const DIR = opt('dir', 'public/assets/words-gen')

// 默认不清历史：vision-qc 的断点逻辑会读全部分片 jsonl，重启即可续跑。
// 只有显式 --fresh 才清空重判（清空会把已经跑完的判读全部丢掉）。
if (args.includes('--fresh')) {
  for (const f of readdirSync('data')) {
    if (/^qc-shard-\d+\.jsonl$/.test(f)) { try { unlinkSync('data/' + f) } catch {} }
  }
}

const log = openSync('qc-run.log', 'w')
const kids = []
for (let i = 0; i < SHARDS; i++) {
  const p = spawn('node', ['scripts/vision-qc.mjs', '--dir', DIR, '--batch', BATCH, '--shard', String(i), '--shards', String(SHARDS)],
    { cwd: process.cwd(), windowsHide: true, stdio: ['ignore', log, log] })
  kids.push(p)
  console.log('shard', i, 'pid', p.pid)
}
const done = await Promise.all(kids.map(p => new Promise(res => p.on('exit', c => res(c)))))
console.log('all shards exited', JSON.stringify(done))
