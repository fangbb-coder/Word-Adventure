#!/usr/bin/env node
// 合并各质检分片的 jsonl 结果 -> data/text-artifacts.json
import fs from 'node:fs';

const files = fs.readdirSync('data').filter(f => /^qc-shard-\d+\.jsonl$/.test(f)).sort();
const hits = [];
let checked = 0, failed = 0;
for (const f of files) {
  for (const line of fs.readFileSync('data/' + f, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const o = JSON.parse(line);
      if (o.err) { failed++; continue; }
      checked++;
      if (o.hasText) hits.push({ file: o.file, text: o.text });
    } catch {}
  }
}
const report = { dir: 'public/assets/words-gen', checked, failed, hits, shards: files.length };
fs.writeFileSync('data/text-artifacts.json', JSON.stringify(report, null, 2), 'utf8');
console.log('shards=' + files.length + ' checked=' + checked + ' withText=' + hits.length + ' failed=' + failed);
