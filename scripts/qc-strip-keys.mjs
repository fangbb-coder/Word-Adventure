#!/usr/bin/env node
// 从各分片质检记录里摘除指定文件的判读结果，让它们能被重新判读。
// 用法: node scripts/qc-strip-keys.mjs --from-file json [--keys a,b]
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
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
const gone = new Set(keys.map(k => k + '.webp'));
let removed = 0;
for (const f of fs.readdirSync('data')) {
  if (!/^qc-shard-\d+\.jsonl$/.test(f)) continue;
  const p = path.join('data', f);
  const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/).filter(Boolean);
  const keep = [];
  for (const line of lines) {
    let name = '';
    try { name = JSON.parse(line).file } catch {}
    if (name && gone.has(name)) { removed++; continue; }
    keep.push(line);
  }
  fs.writeFileSync(p, keep.join('\n') + (keep.length ? '\n' : ''), 'utf8');
}
console.log('stripped=' + removed + ' of ' + keys.length + ' keys');
