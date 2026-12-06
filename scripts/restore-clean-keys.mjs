#!/usr/bin/env node
// 把隔离目录里「已通过复检」的好图恢复回原位，只保留真正还带文字的图待重做。
// 用法: node scripts/restore-clean-keys.mjs --bad-from-log qc-run.log
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const LOG = opt('bad-from-log', 'qc-run.log');
const DIR = 'public/assets/words-gen';
const QUAR = 'data/quarantine-text';

// 最近一轮质检的命中清单（qc-run.log 被每次启动截断，里面就是最新一轮）
const bad = new Set();
for (const line of fs.readFileSync(LOG, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^TEXT (\S+)\s/);
  if (m) bad.add(m[1].replace(/\.webp$/, ''));
}
let restored = 0, kept = 0;
for (const f of fs.readdirSync(QUAR)) {
  if (!f.endsWith('.webp')) continue;
  const key = f.replace(/\.webp$/, '');
  if (bad.has(key)) { kept++; continue; }
  const dst = path.join(DIR, f);
  if (fs.existsSync(dst)) continue;
  try { fs.copyFileSync(path.join(QUAR, f), dst); restored++; } catch {}
}
console.log('restored=' + restored + '  keptForRegen=' + kept + '  badList=' + bad.size);
