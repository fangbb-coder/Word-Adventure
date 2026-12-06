#!/usr/bin/env node
// 用逐个参数探测找出 /videos/generations 的合法参数名
import fs from 'node:fs';

const KEY = (fs.readFileSync('.env.scnet', 'utf8').match(/SCNET_API_KEY\s*=\s*(\S+)/) || [])[1];
const H = { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'X-MultiModal-Async': 'true' };
const LLM = 'https://api.scnet.cn/api/llm/v1';

async function post(body) {
  const r = await fetch(LLM + '/videos/generations', { method: 'POST', headers: H, body: JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status, text: t };
}

// 1) 只给 model，看它抱怨什么
console.log('=== only model ===');
console.log((await post({ model: 'MiniMax-H3' })).text.slice(0, 400));

// 2) 逐个试候选参数名，看哪个不再报 "Unknown request parameter"
const CAND = ['text', 'query', 'input', 'content', 'description', 'image_desc', 'image_description',
  'video_desc', 'caption', 'task_name', 'name', 'subject', 'scene', 'script', 'words', 'prompt_text', 'req'];
console.log('\n=== parameter probing ===');
for (const k of CAND) {
  const body = { model: 'MiniMax-H3' };
  body[k] = 'a red apple on a wooden table';
  const r = await post(body);
  const unknown = /Unknown request parameter/.test(r.text);
  console.log(k.padEnd(20), 'HTTP', r.status, unknown ? 'UNKNOWN-PARAM' : r.text.slice(0, 170).replace(/\s+/g, ' '));
  if (!unknown && r.status !== 422) break;
}

// 3) 合法参数试完后看还缺什么
console.log('\n=== probe missing required ===');
for (const body of [
  { model: 'MiniMax-H3', text: 'a red apple' },
  { model: 'MiniMax-H3', text: 'a red apple', media_type: 'image' },
  { model: 'MiniMax-H3', text: 'a red apple', type: 'image' },
  { model: 'MiniMax-H3', text: 'a red apple', task_type: 'image' },
]) {
  const r = await post(body);
  console.log(JSON.stringify(body).slice(0, 70).padEnd(74), 'HTTP', r.status, r.text.slice(0, 200).replace(/\s+/g, ' '));
}
