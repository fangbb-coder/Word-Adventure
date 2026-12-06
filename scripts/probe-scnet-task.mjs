#!/usr/bin/env node
// 查询已提交的 scnet 任务 + 探测还有哪些多模态模型（用 tasks 查询接口反查）
import fs from 'node:fs';

const KEY = (fs.readFileSync('.env.scnet', 'utf8').match(/SCNET_API_KEY\s*=\s*(\S+)/) || [])[1];
const H = { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'X-MultiModal-Async': 'true' };
const LLM = 'https://api.scnet.cn/api/llm/v1';
const TASK = process.argv[2] || '2129408301281837057';

async function post(pathname, body) {
  const r = await fetch(LLM + pathname, { method: 'POST', headers: H, body: JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status, text: t };
}
async function get(pathname) {
  const r = await fetch(LLM + pathname, { headers: H });
  return { status: r.status, text: await r.text() };
}

console.log('=== task status ===');
for (const body of [{ task_ids: [TASK] }, { task_id: TASK }, { ids: [TASK] }]) {
  const r = await post('/tasks', body);
  console.log('POST /tasks', JSON.stringify(body).slice(0, 40).padEnd(42), 'HTTP', r.status, r.text.replace(/\s+/g, ' ').slice(0, 400));
}
for (const p of ['/tasks?task_id=' + TASK, '/tasks/' + TASK, '/videos/generations?task_id=' + TASK]) {
  const r = await get(p);
  console.log('GET ' + p.slice(0, 34).padEnd(36), 'HTTP', r.status, r.text.replace(/\s+/g, ' ').slice(0, 300));
}

// 试探还有哪些模型走 multimodal 通道：同样只给 model，看是 511(协议不符=存在但走别的协议) 还是 422(不存在)
console.log('\n=== which models exist (511=exists, 422=not exist) ===');
for (const m of ['MiniMax-H3', 'MiniMax-H3-Max', 'MiniMax-M2.5', 'MiniMax-M2.7', 'MiniMax-M3',
  'MiniMax-M3.1-Flash', 'MiniMax-Image-01', 'MiniMax-Image', 'Hailuo', 'Hailuo-02', 'Hailuo-2.3',
  'MiniMax-Voice', 'Kimi-K3.1-Pro', 'GLM-5.4', 'Qwen4-Max', 'SCNet-Max', 'Kling', 'Wan', 'Vidu']) {
  const r = await post('/videos/generations', { model: m, input: { prompt: 'x' } });
  const t = r.text.replace(/\s+/g, ' ');
  const kind = /511/.test(t) ? 'EXISTS(511 协议不符)' : /422/.test(t) ? 'not-exist' : /429/.test(t) ? '429 配额' : 'HTTP' + r.status;
  const detail = /Model Not Exist/.test(t) ? '' : t.slice(0, 130);
  console.log(m.padEnd(20), kind, detail);
}
