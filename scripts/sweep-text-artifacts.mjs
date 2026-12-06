#!/usr/bin/env node
// 文字伪影清扫：找出画面里有文字的插画并删除，让生成通道重新生成。
// 铁律：画面里不能出现文字（拼写题等于送答案）。
//
// 流程：vision-qc 分片结果（data/qc-shard-*.jsonl）-> 合并 -> 备份到 data/quarantine-text/
//       -> 删除 public/assets/words-gen/<key>.webp
// 删除后 pollinations / AI Horde / agnes 的 worker 会自动重新捡起这些词（它们都按 existsSync 跳过已有图）。
//
// 用法: node scripts/sweep-text-artifacts.mjs [--apply] [--out json]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const APPLY = args.includes('--apply');
const RUN_QC = args.includes('--run-qc');
const OUT = opt('out', 'data/text-artifacts.json');
const DIR = 'public/assets/words-gen';
const QUAR = 'data/quarantine-text';

if (!fs.existsSync(DIR)) { console.error('no words-gen dir'); process.exit(2); }
fs.mkdirSync(QUAR, { recursive: true });

if (RUN_QC) {
  console.log('running vision QC over ' + DIR + ' (单进程，全量很慢，建议用 run-qc-shards.mjs 分片)');
  execFileSync('node', ['scripts/vision-qc.mjs', '--dir', DIR, '--out', OUT, '--batch', '8'], {
    stdio: 'inherit', windowsHide: true, shell: 'cmd.exe',
  });
} else {
  console.log('合并质检分片结果...');
  execFileSync('node', ['scripts/vision-qc-merge.mjs'], { stdio: 'inherit', windowsHide: true, shell: 'cmd.exe' });
}

let report;
try { report = JSON.parse(fs.readFileSync(OUT, 'utf8')); }
catch { console.error('no QC report at ' + OUT); process.exit(3); }

const hits = report.hits || [];
console.log('\nchecked=' + report.checked + '  withText=' + hits.length + (APPLY ? '  (APPLY: 会删除命中图)' : '  (dry-run)'));
const removed = [];
for (const h of hits) {
  const base = path.basename(h.file);
  if (!base.endsWith('.webp')) continue;   // 只清 words-gen 里的成品
  const key = base.replace(/\.webp$/, '');
  const src = path.join(DIR, base);
  if (!fs.existsSync(src)) continue;
  if (!APPLY) { console.log('WOULD REMOVE', key, JSON.stringify(h.text).slice(0, 100)); removed.push({ key, file: base, text: h.text }); continue; }
  const bak = path.join(QUAR, base);
  try {
    fs.copyFileSync(src, bak);
    fs.unlinkSync(src);
    removed.push({ key, file: base, text: h.text });
    console.log('REMOVED', key, JSON.stringify(h.text).slice(0, 100));
  } catch (e) {
    console.log('REMOVE FAIL', base, String(e && e.message || e).slice(0, 120));
  }
}
console.log('\nremoved=' + removed.length + ' (quarantine: ' + QUAR + ')');
fs.writeFileSync('data/text-artifacts-removed.json', JSON.stringify(removed, null, 2), 'utf8');

// 把被删图的判读记录从各分片 jsonl 里摘掉 —— 否则重生成的图会被当成「已检过」而漏检
if (removed.length) {
  const gone = new Set(removed.map(r => r.file));
  for (const f of fs.readdirSync('data')) {
    if (!/^qc-shard-\d+\.jsonl$/.test(f)) continue;
    const p = path.join('data', f);
    const keep = fs.readFileSync(p, 'utf8').split(/\r?\n/).filter(line => {
      if (!line.trim()) return false;
      try { return !gone.has(JSON.parse(line).file) } catch { return true }
    });
    fs.writeFileSync(p, keep.join('\n') + (keep.length ? '\n' : ''), 'utf8');
  }
  console.log('已从质检记录中摘除 ' + removed.length + ' 条（返工图会被重新判读）');
}
