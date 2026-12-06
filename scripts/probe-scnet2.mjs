#!/usr/bin/env node
// 深挖 scnet：MiniMax-H3 报 511「不支持 OpenAI Completions 协议」说明模型存在但走别的协议
import fs from 'node:fs';

const KEY = (fs.readFileSync('.env.scnet', 'utf8').match(/SCNET_API_KEY\s*=\s*(\S+)/) || [])[1];
const H = { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
const LLM = 'https://api.scnet.cn/api/llm/v1';
const ANTH = 'https://api.scnet.cn/api/llm/anthropic';

async function hit(label, url, init) {
  try {
    const r = await fetch(url, { ...init, headers: { ...H, ...(init.headers || {}) } });
    const t = await r.text();
    console.log(label.padEnd(46), 'HTTP', r.status, t.slice(0, 260).replace(/\s+/g, ' '));
    return { status: r.status, text: t };
  } catch (e) { console.log(label.padEnd(46), 'ERR', e.message); return null; }
}

// 1) 对照：不存在的模型在 /chat/completions 上报什么错
console.log('=== 1) /chat/completions 对照组 ===');
await hit('chat bogus-model', LLM + '/chat/completions', {
  method: 'POST', body: JSON.stringify({ model: 'zzz-not-a-model', messages: [{ role: 'user', content: 'hi' }] }),
});
await hit('chat GLM-5.4 (plain, no modalities)', LLM + '/chat/completions', {
  method: 'POST', body: JSON.stringify({ model: 'GLM-5.4', messages: [{ role: 'user', content: 'say OK' }], max_tokens: 20 }),
});
await hit('chat MiniMax-H3 (plain)', LLM + '/chat/completions', {
  method: 'POST', body: JSON.stringify({ model: 'MiniMax-H3', messages: [{ role: 'user', content: 'say OK' }], max_tokens: 20 }),
});
await hit('chat MiniMax-H3-Turbo (plain)', LLM + '/chat/completions', {
  method: 'POST', body: JSON.stringify({ model: 'MiniMax-H3-Turbo', messages: [{ role: 'user', content: 'say OK' }], max_tokens: 20 }),
});
await hit('chat MiniMax-M3 (plain)', LLM + '/chat/completions', {
  method: 'POST', body: JSON.stringify({ model: 'MiniMax-M3', messages: [{ role: 'user', content: 'say OK' }], max_tokens: 20 }),
});

// 2) Anthropic 兼容端点
console.log('\n=== 2) anthropic compatible ===');
await hit('anthropic /v1/messages MiniMax-H3', ANTH + '/v1/messages', {
  method: 'POST', body: JSON.stringify({ model: 'MiniMax-H3', max_tokens: 32, messages: [{ role: 'user', content: 'say OK' }] }),
});
await hit('anthropic /v1/messages MiniMax-H3-Turbo', ANTH + '/v1/messages', {
  method: 'POST', body: JSON.stringify({ model: 'MiniMax-H3-Turbo', max_tokens: 32, messages: [{ role: 'user', content: 'say OK' }] }),
});

// 3) 猜图像/视频端点
console.log('\n=== 3) 其它端点 ===');
for (const p of ['/video/generations', '/videos/generations', '/image/generations', '/images', '/tasks', '/video/submit', '/video/create']) {
  await hit('POST ' + p, LLM + p, { method: 'POST', body: JSON.stringify({ model: 'MiniMax-H3', prompt: 'a red apple' }) });
}
