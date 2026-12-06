#!/usr/bin/env node
// 补齐 MiniMax-H3 的 parameters（resolution/duration），并探明是否可出静帧图片
import fs from 'node:fs';

const KEY = (fs.readFileSync('.env.scnet', 'utf8').match(/SCNET_API_KEY\s*=\s*(\S+)/) || [])[1];
const H = { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'X-MultiModal-Async': 'true' };
const LLM = 'https://api.scnet.cn/api/llm/v1';

async function post(body) {
  const r = await fetch(LLM + '/videos/generations', { method: 'POST', headers: H, body: JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status, text: t };
}
const P = 'a red apple on a wooden table, flat vector cartoon for children';

const CAND = [
  { model: 'MiniMax-H3', input: { prompt: P }, parameters: { resolution: '768P', duration: 6 } },
  { model: 'MiniMax-H3', input: { prompt: P }, parameters: { resolution: '1080P', duration: 6 } },
  { model: 'MiniMax-H3', input: { prompt: P }, parameters: { resolution: '720p', duration: 6 } },
  { model: 'MiniMax-H3', input: { prompt: P }, parameters: { resolution: '768P', duration: 5 } },
  { model: 'MiniMax-H3', input: { prompt: P }, parameters: { resolution: '768P', duration: 10 } },
];
for (const b of CAND) {
  const r = await post(b);
  console.log(JSON.stringify(b.parameters).padEnd(46), 'HTTP', r.status, r.text.slice(0, 320).replace(/\s+/g, ' '));
  if (r.status < 400) break;
}
