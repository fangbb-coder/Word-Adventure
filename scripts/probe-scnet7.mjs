#!/usr/bin/env node
// 提交 MiniMax-H3 异步任务并取回结果（修正 task_id 解析）
import fs from 'node:fs';

const KEY = (fs.readFileSync('.env.scnet', 'utf8').match(/SCNET_API_KEY\s*=\s*(\S+)/) || [])[1];
const H = { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'X-MultiModal-Async': 'true' };
const LLM = 'https://api.scnet.cn/api/llm/v1';
const P = 'a red apple on a wooden table, flat vector cartoon for children, no text';

async function post(pathname, body) {
  const r = await fetch(LLM + pathname, { method: 'POST', headers: H, body: JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status, text: t };
}

const sub = await post('/videos/generations', {
  model: 'MiniMax-H3',
  input: { prompt: P },
  parameters: { resolution: '768p', duration: 6, ratio: '1:1' },
});
console.log('submit HTTP', sub.status, sub.text.slice(0, 400));
let j;
try { j = JSON.parse(sub.text); } catch { process.exit(1); }
const taskId = j.task_id || j.output?.task_id || j.data?.task_id;
if (!taskId) { console.log('no task_id'); process.exit(1); }
console.log('\npolling task', taskId);

for (let i = 0; i < 70; i++) {
  await new Promise(r => setTimeout(r, 8000));
  const st = await post('/tasks', { task_ids: [taskId] });
  let s = st.text.replace(/\s+/g, ' ');
  console.log('poll', i, 'HTTP', st.status, s.slice(0, 420));
  if (/Success|success|file_url|video_url|download/i.test(s) && !/Processing|Pending|Running|Queueing|Waiting/i.test(s)) break;
  if (/Failed|Error|error_code":[^n]/i.test(s) && !/error_code":null/.test(s)) break;
}
