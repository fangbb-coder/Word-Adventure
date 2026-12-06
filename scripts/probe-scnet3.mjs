#!/usr/bin/env node
// scnet 异步多模态端点深挖：/videos/generations + X-MultiModal-Async
import fs from 'node:fs';

const KEY = (fs.readFileSync('.env.scnet', 'utf8').match(/SCNET_API_KEY\s*=\s*(\S+)/) || [])[1];
const H = { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
const LLM = 'https://api.scnet.cn/api/llm/v1';

async function hit(label, url, init) {
  try {
    const r = await fetch(url, { ...init, headers: { ...H, ...(init.headers || {}) } });
    const t = await r.text();
    console.log('\n### ' + label + '  HTTP ' + r.status);
    console.log(t.slice(0, 900));
    return { status: r.status, text: t };
  } catch (e) { console.log(label, 'ERR', e.message); return null; }
}

// 1) 带异步头调 videos/generations，试探参数形状
console.log('=== 1) /videos/generations + X-MultiModal-Async ===');
for (const body of [
  { model: 'MiniMax-H3', prompt: 'a red apple on a wooden table' },
  { model: 'MiniMax-H3', prompt: 'a red apple on a wooden table', media_type: 'image' },
  { model: 'MiniMax-H3', prompt: 'a red apple on a wooden table', task_type: 'image' },
  { model: 'MiniMax-H3', prompt: 'a red apple on a wooden table', type: 'image' },
  { model: 'MiniMax-H3', prompt: 'a red apple on a wooden table', media: 'image' },
]) {
  const r = await hit('body=' + JSON.stringify(body).slice(0, 90), LLM + '/videos/generations', {
    method: 'POST',
    headers: { 'X-MultiModal-Async': 'true' },
    body: JSON.stringify(body),
  });
  if (r && r.status < 400 && r.text.includes('task_id')) break;
}

// 2) images/generations 加异步头
console.log('\n=== 2) /images/generations + X-MultiModal-Async ===');
for (const m of ['MiniMax-H3', 'MiniMax-Image', 'MiniMax-M2.5', 'MiniMax-M3']) {
  await hit('images ' + m, LLM + '/images/generations', {
    method: 'POST',
    headers: { 'X-MultiModal-Async': 'true' },
    body: JSON.stringify({ model: m, prompt: 'a red apple on a wooden table' }),
  });
}

// 3) tasks 查询接口
console.log('\n=== 3) /tasks ===');
await hit('tasks empty', LLM + '/tasks', { method: 'POST', body: JSON.stringify({}) });
await hit('tasks list', LLM + '/tasks?task_ids=', { method: 'GET' });
await hit('GET /tasks', LLM + '/tasks', { method: 'GET' });
