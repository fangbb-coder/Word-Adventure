#!/usr/bin/env node
// 穷举探测 scnet（超算 a）是否有图像模型
// 凭据只从 .env.scnet 读
import fs from 'node:fs';

const KEY = (fs.readFileSync('.env.scnet', 'utf8').match(/SCNET_API_KEY\s*=\s*(\S+)/) || [])[1];
if (!KEY) { console.error('missing SCNET_API_KEY'); process.exit(2); }
const H = { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
const BASE = 'https://api.scnet.cn/api/llm/v1';

// A) 各种列表端点
console.log('=== A) list endpoints ===');
for (const p of ['/models', '/models?limit=500', '/models?type=image', '/models?category=image', '/model/list', '/models/all']) {
  try {
    const r = await fetch(BASE + p, { headers: H });
    const t = await r.text();
    let n = '?';
    try { const j = JSON.parse(t); n = (j.data || j.models || []).length; } catch {}
    console.log(p, '-> HTTP', r.status, 'len', t.length, 'items', n);
    if (r.status === 200 && t.length < 6000) console.log('   ', t.slice(0, 400));
  } catch (e) { console.log(p, 'ERR', e.message); }
}

// B) images/generations 端点用候选模型名
console.log('\n=== B) /images/generations candidates ===');
const CAND = [
  'MiniMax-H3', 'MiniMax-H3-Turbo', 'MiniMax-H3-Max', 'minimax-H3',
  'MiniMax-Image', 'MiniMax-Image-01', 'MiniMax-M2.5', 'MiniMax-M2.7', 'MiniMax-M3',
  'MiniMax-M3.1-Flash', 'Seedream', 'seedream', 'doubao-seedream', 'seedream-4.0',
  'FLUX', 'flux', 'flux-1-schnell', 'SDXL', 'gpt-image-1', 'DALL-E-3', 'imagen',
  'GLM-5.4', 'Kimi-K3.1-Pro', 'Qwen4-Max',
];
for (const m of CAND) {
  try {
    const r = await fetch(BASE + '/images/generations', {
      method: 'POST', headers: H,
      body: JSON.stringify({ model: m, prompt: 'a red apple on a white table', n: 1 }),
    });
    const t = await r.text();
    console.log(m.padEnd(20), 'HTTP', r.status, t.slice(0, 160).replace(/\s+/g, ' '));
  } catch (e) { console.log(m.padEnd(20), 'ERR', e.message); }
}

// C) chat/completions 带 modalities
console.log('\n=== C) /chat/completions with modalities ===');
for (const m of ['MiniMax-H3', 'MiniMax-M2.5', 'MiniMax-M3', 'GLM-5.4']) {
  try {
    const r = await fetch(BASE + '/chat/completions', {
      method: 'POST', headers: H,
      body: JSON.stringify({
        model: m,
        messages: [{ role: 'user', content: 'generate an image of a red apple' }],
        modalities: ['image', 'text'],
      }),
    });
    const t = await r.text();
    console.log(m.padEnd(14), 'HTTP', r.status, t.slice(0, 220).replace(/\s+/g, ' '));
  } catch (e) { console.log(m.padEnd(14), 'ERR', e.message); }
}
