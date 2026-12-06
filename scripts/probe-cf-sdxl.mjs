#!/usr/bin/env node
// 实测 Cloudflare Workers AI 的 SDXL 通道（凭据只从 .env.ai 读）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = fs.readFileSync(path.join(ROOT, '.env.ai'), 'utf8');
const token = (raw.match(/CLOUDFLARE_AI_TOKEN\s*=\s*(\S+)/) || [])[1];
const account = (raw.match(/CLOUDFLARE_ACCOUNT_ID\s*=\s*(\S+)/) || [])[1];
if (!token || !account) { console.error('missing creds in .env.ai'); process.exit(2); }

const MODELS = [
  '@cf/stabilityai/stable-diffusion-xl-base-1.0',
  '@cf/black-forest-labs/flux-1-schnell',
];
const PROMPT = 'A small orange fox sitting in a sunny meadow, flat vector cartoon for a children picture book, simple shapes, plain white background, absolutely no text, no letters, no watermark';

for (const model of MODELS) {
  const url = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/ai/run/' + model;
  const t0 = Date.now();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prompt: PROMPT, steps: 4 }),
  });
  const ct = res.headers.get('content-type') || '';
  console.log('\n=== ' + model + ' ===');
  console.log('HTTP', res.status, 'ct=' + ct, 'elapsed=' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
  if (!res.ok) {
    const txt = await res.text();
    console.log('body:', txt.slice(0, 700));
    continue;
  }
  if (ct.includes('json')) {
    const j = await res.json();
    console.log('json:', JSON.stringify(j).slice(0, 700));
    continue;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  console.log('binary bytes:', buf.length);
  const dir = path.join(ROOT, 'data', 'cf-out');
  fs.mkdirSync(dir, { recursive: true });
  const ext = ct.includes('png') ? 'png' : ct.includes('jpeg') ? 'jpg' : 'webp';
  const fp = path.join(dir, 'cf-' + model.split('/').pop().replace(/[^a-z0-9]+/gi, '_') + '.' + ext);
  fs.writeFileSync(fp, buf);
  console.log('saved', fp);
}
