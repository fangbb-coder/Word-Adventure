#!/usr/bin/env node
// 反推 MultiModalInputDto 的字段结构
import fs from 'node:fs';

const KEY = (fs.readFileSync('.env.scnet', 'utf8').match(/SCNET_API_KEY\s*=\s*(\S+)/) || [])[1];
const H = { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'X-MultiModal-Async': 'true' };
const LLM = 'https://api.scnet.cn/api/llm/v1';

async function post(body) {
  const r = await fetch(LLM + '/videos/generations', { method: 'POST', headers: H, body: JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status, text: t };
}

const SHAPES = [
  { model: 'MiniMax-H3', input: 'a red apple on a wooden table' },
  { model: 'MiniMax-H3', input: { prompt: 'a red apple on a wooden table' } },
  { model: 'MiniMax-H3', input: { text: 'a red apple on a wooden table' } },
  { model: 'MiniMax-H3', input: { content: 'a red apple on a wooden table' } },
  { model: 'MiniMax-H3', input: { desc: 'a red apple on a wooden table' } },
  { model: 'MiniMax-H3', input: { description: 'a red apple on a wooden table' } },
  { model: 'MiniMax-H3', input: { query: 'a red apple on a wooden table' } },
  { model: 'MiniMax-H3', input: { image_desc: 'a red apple on a wooden table' } },
  { model: 'MiniMax-H3', input: { video_desc: 'a red apple on a wooden table' } },
  { model: 'MiniMax-H3', input: { image_description: 'a red apple on a wooden table' } },
  { model: 'MiniMax-H3', input: { media_type: 'image', prompt: 'a red apple' } },
  { model: 'MiniMax-H3', input: { type: 'image', prompt: 'a red apple' } },
  { model: 'MiniMax-H3', input: { media_type: 'image', text: 'a red apple' } },
  { model: 'MiniMax-H3', input: { media_type: 'image', desc: 'a red apple' } },
];

for (const s of SHAPES) {
  const r = await post(s);
  console.log(JSON.stringify(s.input).slice(0, 60).padEnd(62), 'HTTP', r.status, r.text.slice(0, 220).replace(/\s+/g, ' '));
}
