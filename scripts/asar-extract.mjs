#!/usr/bin/env node
// 从 WorkBuddy 的 app.asar 里定位并提取文件（asar 格式解析）
// 用法: node scripts/asar-extract.mjs <asar路径> <正则匹配路径> [输出目录]
import fs from 'node:fs';
import path from 'node:path';

const ASAR = process.argv[2];
const MATCH = new RegExp(process.argv[3] || 'cli/dist', 'i');
const OUTDIR = process.argv[4] || '';

const fd = fs.openSync(ASAR, 'r');
const hdr = Buffer.alloc(16);
fs.readSync(fd, hdr, 0, 16, 0);
// asar: [4B pickle size][4B header size][4B header size][4B header size][header json]
const headerSize = hdr.readUInt32LE(12);
const headBuf = Buffer.alloc(headerSize);
fs.readSync(fd, headBuf, 0, headerSize, 16);
const header = JSON.parse(headBuf.toString('utf8'));
const dataOffset = 16 + headerSize;

function walk(node, prefix, out) {
  for (const [name, meta] of Object.entries(node.files || {})) {
    const p = prefix ? prefix + '/' + name : name;
    if (meta.files) walk(meta, p, out);
    else out.push({ path: p, size: meta.size, offset: Number(meta.offset || 0) });
  }
  return out;
}
const all = walk(header, '', []);
const hits = all.filter((f) => MATCH.test(f.path));

console.log('total files in asar:', all.length);
console.log('matched:', hits.length);
for (const h of hits.slice(0, 200)) console.log('  ', h.path, h.size);

if (OUTDIR && hits.length) {
  fs.mkdirSync(OUTDIR, { recursive: true });
  for (const h of hits) {
    const dest = path.join(OUTDIR, h.path.replace(/[\\/]/g, '__'));
    const buf = Buffer.alloc(h.size);
    fs.readSync(fd, buf, 0, h.size, dataOffset + h.offset);
    fs.writeFileSync(dest, buf);
  }
  console.log('\nextracted', hits.length, 'files to', OUTDIR);
}
fs.closeSync(fd);
