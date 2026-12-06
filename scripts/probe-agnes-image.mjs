#!/usr/bin/env node
// 实测 agnes-ai API Hub 的图像模型（凭据只从 .env.agnes 读）
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = fs.readFileSync(path.join(ROOT, '.env.agnes'), 'utf8');
const KEY = (raw.match(/AGNES_API_KEY\s*=\s*(\S+)/) || [])[1];
if (!KEY) { console.error('missing AGNES_API_KEY'); process.exit(2); }

const BASE = 'https://apihub.agnes-ai.com/v1';
const MODEL = process.argv[2] || 'agnes-image-2.5-flash';
const PROMPT = 'A small orange fox sitting in a sunny meadow, flat vector cartoon for a children picture book, bold simple shapes, plain white background, absolutely no text, no letters, no words, no watermark';

console.log('model:', MODEL);
const t0 = Date.now();
const res = await fetch(BASE + '/images/generations', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ model: MODEL, prompt: PROMPT, n: 1, size: '1024x1024' }),
});
console.log('HTTP', res.status, 'elapsed', ((Date.now() - t0) / 1000).toFixed(1) + 's');
const txt = await res.text();
if (!res.ok) { console.log('body:', txt.slice(0, 900)); process.exitCode = 1; }
else {
  const j = JSON.parse(txt);
  console.log('top keys:', Object.keys(j));
  const imgs = j.data || [];
  console.log('images:', imgs.length, 'task_id:', j.task_id || '-');
  const dir = path.join(ROOT, 'data', 'agnes-out');
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < imgs.length; i++) {
    const im = imgs[i];
    let buf = null;
    if (im.b64_json) {
      buf = Buffer.from(im.b64_json, 'base64');
    } else if (im.url) {
      console.log('url:', String(im.url).slice(0, 180));
      const ir = await fetch(im.url);
      buf = Buffer.from(await ir.arrayBuffer());
    }
    if (!buf) { console.log('item', i, 'no payload', JSON.stringify(im).slice(0, 200)); continue; }
    const fp = path.join(dir, 'agnes-' + MODEL.replace(/[^a-z0-9]+/gi, '_') + '-' + i + '.bin');
    fs.writeFileSync(fp, buf);
    let meta = null;
    try { meta = await sharp(buf).metadata(); } catch (e) { console.log('sharp decode fail', e.message); }
    console.log('saved', fp, buf.length, 'bytes  head=' + buf.slice(0, 4).toString('hex'),
      meta ? (meta.format + ' ' + meta.width + 'x' + meta.height) : '(unknown format)');
  }
}
