#!/usr/bin/env node
// 实测某个 OpenRouter 模型能否文生图。
// 用法: node scripts/test-openrouter-image.mjs <modelId> [outName]
// 凭据只从 .env.openrouter 读。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readKey() {
  const txt = fs.readFileSync(path.join(ROOT, '.env.openrouter'), 'utf8');
  const m = txt.match(/^OPENROUTER_API_KEY\s*=\s*(\S+)\s*$/m);
  if (!m) throw new Error('OPENROUTER_API_KEY not found');
  return m[1];
}

const model = process.argv[2] || 'openrouter/free';
const outName = process.argv[3] || 'openrouter-test';
const KEY = readKey();
const BASE = 'https://openrouter.ai/api/v1';

const PROMPT = 'A small orange fox standing in a sunny meadow, flat vector illustration style, children picture book, no text, no letters, no words, no watermark';

console.log('model:', model);
console.log('proxy env:', process.env.HTTPS_PROXY || process.env.https_proxy || '(none)');
const t0 = Date.now();
const res = await fetch(BASE + '/chat/completions', {
  dispatcher: undefined,
  method: 'POST',
  headers: {
    Authorization: 'Bearer ' + KEY,
    'Content-Type': 'application/json',
    'HTTP-User-Agent': 'WordAdventure/1.0 (illustration probe)',
  },
  body: JSON.stringify({
    model,
    messages: [{ role: 'user', content: PROMPT }],
    modalities: ['image', 'text'],
    image_config: { aspect_ratio: '1:1' },
  }),
});
console.log('HTTP', res.status, 'elapsed', ((Date.now() - t0) / 1000).toFixed(1) + 's');
const raw = await res.text();

let body;
try { body = JSON.parse(raw); } catch { console.log('non-JSON body:', raw.slice(0, 800)); process.exit(1); }

if (!res.ok) {
  console.log('ERROR body:', JSON.stringify(body).slice(0, 1200));
  process.exitCode = 2;
}

const msg = body.choices?.[0]?.message || {};
console.log('content:', JSON.stringify(msg.content || '').slice(0, 400));
console.log('images in response:', Array.isArray(msg.images) ? msg.images.length : 'none');
console.log('usage:', JSON.stringify(body.usage || {}));

if (Array.isArray(msg.images) && msg.images.length) {
  const dir = path.join(ROOT, 'data', 'openrouter-out');
  fs.mkdirSync(dir, { recursive: true });
  let i = 0;
  for (const img of msg.images) {
    const url = img.image_url?.url || img.url || '';
    const b64 = url.startsWith('data:') ? url.split(',')[1] : url;
    const ext = url.startsWith('data:image/png') ? 'png' : url.startsWith('data:image/jpeg') ? 'jpg' : 'webp';
    const fp = path.join(dir, outName + '-' + i + '.' + ext);
    fs.writeFileSync(fp, Buffer.from(b64, 'base64'));
    console.log('saved', fp, fs.statSync(fp).size, 'bytes');
    i++;
  }
  console.log('SUCCESS: image generated');
} else {
  console.log('NO IMAGE. full message keys:', Object.keys(msg));
  console.log('raw slice:', raw.slice(0, 1000));
  process.exitCode = 3;
}
