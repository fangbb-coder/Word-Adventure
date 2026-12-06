#!/usr/bin/env node
// 实测 agnes-ai 出图速率与并发上限（连续 12 张，并发 4）
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KEY = (fs.readFileSync(path.join(ROOT, '.env.agnes'), 'utf8').match(/AGNES_API_KEY\s*=\s*(\S+)/) || [])[1];
const BASE = 'https://apihub.agnes-ai.com/v1';
const MODEL = process.argv[2] || 'agnes-image-2.5-flash';
const N = parseInt(process.argv[3] || '12', 10);
const CONC = parseInt(process.argv[4] || '4', 10);

const SCENES = [
  'a red apple on a wooden table',
  'a golden necklace with a blue gem',
  'children sitting around a classroom table',
  'a giraffe standing in a green field',
  'a long road between green hills',
  'a panda eating bamboo',
  'a boy reading a book in a park',
  'a yellow taxi on a city street',
  'a red kettle on a kitchen table',
  'a green frog on a lily pad',
  'a stack of colorful building blocks',
  'a blue backpack on a chair',
];

const STYLE = ', flat vector cartoon for a children picture book, bold simple shapes, thick clean outlines, bright cheerful colours, plain white background, single centred subject, friendly and safe for kids, absolutely no text, no letters, no words, no numbers, no watermark, no signature';

let idx = 0;
const dir = path.join(ROOT, 'data', 'agnes-rate');
fs.mkdirSync(dir, { recursive: true });

async function one(i) {
  const prompt = SCENES[i % SCENES.length] + STYLE;
  const t0 = Date.now();
  const res = await fetch(BASE + '/images/generations', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, prompt, n: 1, size: '1024x1024' }),
  });
  if (!res.ok) {
    const t = await res.text();
    return { i, err: 'HTTP ' + res.status + ' ' + t.slice(0, 200) };
  }
  const j = await res.json();
  const im = (j.data || [])[0];
  let buf = null;
  if (im && im.url) {
    const ir = await fetch(im.url);
    buf = Buffer.from(await ir.arrayBuffer());
  } else if (im && im.b64_json) {
    buf = Buffer.from(im.b64_json, 'base64');
  }
  if (!buf) return { i, err: 'no image' };
  const meta = await sharp(buf).metadata();
  const fp = path.join(dir, 'r' + i + '.png');
  fs.writeFileSync(fp, buf);
  return { i, ms: Date.now() - t0, bytes: buf.length, dim: meta.width + 'x' + meta.height, buf };
}

const t0 = Date.now();
const tasks = [];
for (let i = 0; i < N; i++) tasks.push(one(i));
// 并发池
const results = [];
const pool = Array.from({ length: CONC }, async () => {
  while (true) {
    const i = idx++;
    if (i >= N) return;
    results.push(await one(i));
  }
});
await Promise.all(pool);
const wall = (Date.now() - t0) / 1000;
const ok = results.filter(x => !x.err);
console.log('model=' + MODEL + '  ok=' + ok.length + '/' + N + '  wall=' + wall.toFixed(1) + 's  rate=' + (ok.length / wall * 3600).toFixed(0) + '/hour');
for (const r of results) console.log(r.err ? 'ERR ' + r.i + ' ' + r.err : 'OK ' + r.i + ' ' + r.ms + 'ms ' + r.dim);
const comps = [];
for (const r of ok.slice(0, 12)) {
  const b = await sharp(r.buf).resize(280, 280, { fit: 'contain', background: '#fff' }).png().toBuffer();
  comps.push({ input: b, left: (comps.length % 4) * 280, top: Math.floor(comps.length / 4) * 280 });
}
if (comps.length) await sharp({ create: { width: 1120, height: 280 * Math.ceil(comps.length / 4), channels: 3, background: '#ffffff' } }).composite(comps).png().toFile(path.join(dir, '_sheet.png'));
console.log('sheet:', path.join(dir, '_sheet.png'));
