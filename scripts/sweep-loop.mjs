#!/usr/bin/env node
// 增量清扫循环：每隔 N 分钟合并一次质检结果并删除命中图（返工），
// 让生成通道自动重做，与质检并行推进。
// 用法: node scripts/sweep-loop.mjs [--interval-min 4] [--max-min 180]
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const INTERVAL = parseInt(opt('interval-min', '4'), 10) * 60 * 1000;
const MAX_MIN = parseInt(opt('max-min', '180'), 10);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const deadline = Date.now() + MAX_MIN * 60 * 1000;
let round = 0;
while (Date.now() < deadline) {
  round++;
  try {
    const out = execFileSync('node', ['scripts/sweep-text-artifacts.mjs', '--apply'], { encoding: 'utf8', windowsHide: true, shell: 'cmd.exe' });
    const keep = out.split(/\r?\n/).filter(l => /checked=|removed=|已从质检/.test(l));
    console.log('[round ' + round + '] ' + keep.join(' | '));
  } catch (e) {
    console.log('[round ' + round + '] sweep failed: ' + String(e && e.message || e).slice(0, 200));
  }
  await sleep(INTERVAL);
}
console.log('sweep loop finished after ' + round + ' rounds');
