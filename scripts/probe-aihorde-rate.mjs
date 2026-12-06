#!/usr/bin/env node
// 实测 AI Horde 匿名 key 的提交速率上限与出图质量
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://aihorde.net/api/v2';
const HEAD = { apikey: '0000000000', 'Client-Agent': 'wordadventure:1.0:fangbb', 'Content-Type': 'application/json', Accept: 'application/json' };

async function api(p, init = {}) {
  const res = await fetch(BASE + p, { ...init, headers: { ...HEAD, ...(init.headers || {}) } });
  const t = await res.text();
  let b; try { b = JSON.parse(t); } catch { b = t; }
  return { status: res.status, body: b, headers: res.headers };
}

// 1) 连打 8 次提交，看第几次开始 429
console.log('=== burst submit test ===');
const ids = [];
for (let i = 0; i < 8; i++) {
  const r = await api('/generate/async', {
    method: 'POST',
    body: JSON.stringify({
      prompt: 'flat vector children book illustration, a red apple on a wooden table, simple shapes, plain white background, no text, no letters, no watermark',
      params: { sampler_name: 'k_euler_a', cfg_scale: 7, steps: 20, n: 1, width: 512, height: 512 },
      nsfw: false, c2p: true, r2: true, shared: false, dry_run: false,
    }),
  });
  const rid = r.body && r.body.id;
  console.log('submit', i, 'HTTP', r.status, rid || JSON.stringify(r.body).slice(0, 160));
  if (r.status === 202 && rid) ids.push(rid);
  const rl = r.headers.get('x-ratelimit-remaining') || r.headers.get('X-Ratelimit-Remaining');
  if (rl !== null) console.log('   ratelimit-remaining:', rl);
}

// 2) 等全部完成并下载
console.log('\n=== wait & fetch ===');
const dir = path.join(ROOT, 'data', 'aihorde-out');
fs.mkdirSync(dir, { recursive: true });
for (const id of ids) {
  let done = false;
  for (let i = 0; i < 90 && !done; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    const st = await api('/generate/status/' + id);
    const g = st.body?.generations || [];
    const ok = g.find((x) => x.state === 'ok' && x.img);
    const fail = g.find((x) => x.state === 'faulted' || x.state === 'censored');
    if (ok) {
      const ir = await fetch(ok.img);
      const buf = Buffer.from(await ir.arrayBuffer());
      const fp = path.join(dir, 'ah-' + id.slice(0, 8) + '.webp');
      fs.writeFileSync(fp, buf);
      console.log('OK', fp, buf.length, 'bytes  ct=' + ir.headers.get('content-type'), 'model=' + ok.model, 'worker=' + ok.worker_name);
      done = true;
    } else if (fail) {
      console.log('FAIL', id, fail.state, JSON.stringify(fail).slice(0, 200));
      done = true;
    }
  }
  if (!done) console.log('TIMEOUT', id);
}
