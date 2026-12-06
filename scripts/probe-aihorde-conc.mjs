#!/usr/bin/env node
// 实测 AI Horde：并发吞吐 + 负面提示词 + 模型选择
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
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

const SCENE = 'a small orange fox sitting in a sunny green meadow,';
const STYLE = ' flat vector cartoon for a children picture book, bold simple shapes, thick clean outlines, bright cheerful colours, plain white background, single centred subject, friendly and safe for kids, no text';
const NEG = 'text, letters, words, numbers, caption, label, signature, watermark, typography, multiple objects, multiple animals, photo, photorealistic, 3d render, dark background, cluttered background, blurry, low quality, extra limbs, deformed';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastSubmit = 0;

async function submitThrottled(payload) {
  // AI Horde 提交限速：2 次/秒
  for (let i = 0; i < 40; i++) {
    const gap = lastSubmit + 550 - Date.now();
    if (gap > 0) await sleep(gap);
    lastSubmit = Date.now();
    const r = await api('/generate/async', { method: 'POST', body: JSON.stringify(payload) });
    if (r.status !== 429) return r;
    await sleep(600);
  }
  return { status: 429, body: { message: 'throttle exhausted' } };
}

async function one(model, tag) {
  const t0 = Date.now();
  const r = await submitThrottled({
      prompt: SCENE + STYLE,
      negative_prompt: NEG,
      params: { sampler_name: 'k_euler_a', cfg_scale: 8, steps: 24, n: 1, width: 512, height: 512, seed: String(Math.floor(Math.random() * 1e9)) },
      nsfw: false, c2p: true, r2: true, shared: false,
      ...(model ? { model } : {}),
  });
  if (r.status !== 202) return { tag, err: 'submit HTTP ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 120) };
  const id = r.body.id;
  for (let i = 0; i < 80; i++) {
    await new Promise((r2) => setTimeout(r2, 4000));
    const st = await api('/generate/status/' + id);
    const g = st.body?.generations || [];
    const ok = g.find((x) => x.state === 'ok' && x.img);
    const bad = g.find((x) => x.state === 'faulted' || x.state === 'censored' || x.state === 'csam');
    if (ok) {
      const ir = await fetch(ok.img);
      const buf = Buffer.from(await ir.arrayBuffer());
      const meta = await sharp(buf).metadata();
      return { tag, id, model: ok.model, worker: ok.worker_name, ms: Date.now() - t0, bytes: buf.length, dim: meta.width + 'x' + meta.height, buf };
    }
    if (bad) return { tag, id, err: 'state=' + bad.state };
  }
  return { tag, id, err: 'timeout' };
}

// 1) 模型对比（并发 4，同时提交）
const models = process.argv[2] ? process.argv[2].split(',') : [''];
console.log('=== concurrent test, models:', JSON.stringify(models), '===');
const t0 = Date.now();
const tasks = [];
for (let i = 0; i < 8; i++) tasks.push(one(models[i % models.length], 'j' + i));
const res = await Promise.all(tasks);
const dir = path.join(ROOT, 'data', 'aihorde-out');
fs.mkdirSync(dir, { recursive: true });
let okc = 0;
const bufs = [];
for (const x of res) {
  if (x.buf) {
    okc++;
    const fp = path.join(dir, 'c-' + x.tag + '-' + x.model.replace(/[^a-z0-9]/gi, '_') + '.webp');
    fs.writeFileSync(fp, x.buf);
    bufs.push({ f: x.tag + '/' + x.model, b: x.buf });
    console.log('OK', x.tag, x.model, x.worker, x.ms + 'ms', x.bytes + 'B', x.dim);
  } else {
    console.log('ERR', x.tag, x.err);
  }
}
console.log('success', okc + '/' + res.length, 'wall', ((Date.now() - t0) / 1000).toFixed(1) + 's');
const comps = [];
for (let i = 0; i < bufs.length; i++) {
  const b = await sharp(bufs[i].b).resize(256, 256, { fit: 'contain', background: '#fff' }).png().toBuffer();
  comps.push({ input: b, left: (i % 4) * 256, top: Math.floor(i / 4) * 256 });
}
if (comps.length) await sharp({ create: { width: 1024, height: 256 * Math.ceil(comps.length / 4), channels: 3, background: '#ffffff' } }).composite(comps).png().toFile(path.join(dir, '_conc.png'));
console.log('contact:', path.join(dir, '_conc.png'));
