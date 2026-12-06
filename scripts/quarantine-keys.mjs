#!/usr/bin/env node
// 按词头批量隔离（备份 + 删除）插画，让生成通道用新提示词重做。
// 用法: node scripts/quarantine-keys.mjs [--keys a,b,c] [--from-file json] [--apply]
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const APPLY = args.includes('--apply');
const DIR = 'public/assets/words-gen';
const QUAR = 'data/quarantine-text';

let keys = [];
const inline = opt('keys', '');
if (inline) keys = inline.split(',').map(s => s.trim()).filter(Boolean);
const fromFile = opt('from-file', '');
if (fromFile) {
  const j = JSON.parse(fs.readFileSync(fromFile, 'utf8'));
  const arr = Array.isArray(j) ? j : (j.hits || []).map(h => String(h.file || '').replace(/\.webp$/, ''));
  keys.push(...arr.map(s => String(s).replace(/\.webp$/, '')).filter(Boolean));
}
keys = [...new Set(keys)];
fs.mkdirSync(QUAR, { recursive: true });
let done = 0;
for (const k of keys) {
  const src = path.join(DIR, k + '.webp');
  if (!fs.existsSync(src)) continue;
  if (!APPLY) { console.log('WOULD QUARANTINE ' + k); done++; continue; }
  try {
    fs.copyFileSync(src, path.join(QUAR, k + '.webp'));
    fs.unlinkSync(src);
    done++;
  } catch (e) { console.log('FAIL ' + k + ' ' + String(e && e.message || e).slice(0, 100)); }
}
console.log((APPLY ? 'quarantined=' : 'would quarantine=') + done + '/' + keys.length);
