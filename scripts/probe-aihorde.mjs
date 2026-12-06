#!/usr/bin/env node
// 探测 AI Horde：匿名 key 的免费众包生图通道是否可用
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://aihorde.net/api/v2';
const AGENT = 'wordadventure:1.0:fangbb';
const ANON_KEY = '0000000000';

async function api(pathname, init = {}) {
  const res = await fetch(BASE + pathname, {
    ...init,
    headers: {
      apikey: ANON_KEY,
      'Client-Agent': AGENT,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body };
}

// 1) 模型列表
const models = await api('/status/models?type=image');
console.log('models HTTP', models.status);
if (models.status === 200) {
  const list = models.body.map((m) => ({ name: m.name, count: m.count, jobs: m.jobs, nsfw: m.nsfw, queued: m.queued }));
  console.log('image models:', list.length);
  for (const m of list) console.log('  ', m.name, 'workers=' + m.count, 'jobs=' + m.jobs, 'queued=' + m.queued);
} else {
  console.log(JSON.stringify(models.body).slice(0, 500));
}

// 2) 提交一个生成任务
const prompt = 'a small orange fox sitting in a sunny meadow, flat vector illustration, children picture book, simple shapes, plain white background, no text, no letters, no watermark';
const sub = await api('/generate/async', {
  method: 'POST',
  body: JSON.stringify({
    prompt,
    params: { sampler_name: 'k_euler_a', cfg_scale: 7, steps: 20, n: 1, width: 512, height: 512, seed: undefined },
    nsfw: false,
    c2p: true,
    r2: true,
    shared: false,
  }),
});
console.log('\nsubmit HTTP', sub.status);
console.log(JSON.stringify(sub.body).slice(0, 500));
if (sub.status !== 202 || !sub.body.id) { process.exitCode = 1; }
else {
  const id = sub.body.id;
  console.log('job id:', id);
  // 3) 轮询
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    const st = await api('/generate/check/' + id);
    const s = st.body;
    console.log('  check', JSON.stringify(s));
    if (s.finished) {
      const st2 = await api('/generate/status/' + id);
      console.log('status body:', JSON.stringify(st2.body).slice(0, 700));
      const res = await api('/generate/results/' + id);
      console.log('results HTTP', res.status, 'type', typeof res.body, 'len', JSON.stringify(res.body || '').length);
      console.log('results raw head:', String(res.body).slice(0, 300));
      const dir = path.join(ROOT, 'data', 'aihorde-out');
      fs.mkdirSync(dir, { recursive: true });
      if (Array.isArray(res.body)) {
        let i2 = 0;
        for (const item of res.body) {
          if (item.img || item.img2) {
            const b64 = (item.img || item.img2).split(',').pop();
            const fp = path.join(dir, 'aihorde-' + id + '-' + i2 + '.png');
            fs.writeFileSync(fp, Buffer.from(b64, 'base64'));
            console.log('saved', fp, fs.statSync(fp).size, 'bytes');
          }
          i2++;
        }
      } else {
        console.log('results body keys:', Object.keys(res.body || {}));
      }
      break;
    }
  }
}
