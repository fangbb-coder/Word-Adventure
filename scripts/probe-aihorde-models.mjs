#!/usr/bin/env node
// 模型对比：同一批场景跑多个模型，找水印/文字伪影最少的
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://aihorde.net/api/v2';
const HEAD = { apikey: '0000000000', 'Client-Agent': 'wordadventure:1.0:fangbb', 'Content-Type': 'application/json', Accept: 'application/json' };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function api(p, init = {}) {
  const res = await fetch(BASE + p, { ...init, headers: { ...HEAD, ...(init.headers || {}) } });
  const t = await res.text();
  let b; try { b = JSON.parse(t); } catch { b = t; }
  return { status: res.status, body: b };
}

const NEG = 'text, letters, words, alphabet, writing, font, typography, caption, label, subtitle, sign, signature, watermark, logo, stock photo, photos.com, gettyimages, shutterstock, adobe stock, ui, multiple objects, multiple animals, photo, photorealistic, 3d render, dark background, cluttered background, blurry, low quality, deformed, extra limbs, numbers, digits, dial, gauge, scale markings';

const SCENES = [
  'a kilogram weight scale with a red ball on it',
  'a long road between green hills',
  'a yellow taxi driving on a city street',
  'a golden necklace with a blue gem pendant',
];

const MODELS = process.argv[2].split('|');

let lastSubmit = 0;
async function submit(payload) {
  for (let a = 1; a <= 30; a++) {
    const gap = lastSubmit + 550 - Date.now();
    if (gap > 0) await sleep(gap);
    lastSubmit = Date.now();
    const r = await api('/generate/async', { method: 'POST', body: JSON.stringify(payload) });
    if (r.status === 202 && r.body?.id) return r.body.id;
    if (r.status === 429) { await sleep(700 * a); continue; }
    if (r.status === 400) { console.log('  400', JSON.stringify(r.body).slice(0, 160)); return null; }
    await sleep(2000 * a);
  }
  return null;
}

async function one(model, scene, i) {
  const id = await submit({
    prompt: scene + ', flat vector cartoon for a children picture book, bold simple shapes, thick clean outlines, bright cheerful colours, plain white background, single centred subject, friendly and safe for kids, absolutely no writing of any kind',
    negative_prompt: NEG,
    params: { sampler_name: 'k_euler_a', cfg_scale: 8, steps: 24, n: 1, width: 512, height: 512, seed: String(1000 + i * 7919) },
    nsfw: false, c2p: true, r2: true, shared: false,
    model,
  });
  if (!id) return { model, scene, err: 'submit' };
  for (let k = 0; k < 150; k++) {
    await sleep(4000);
    const st = await api('/generate/status/' + id);
    if (st.status !== 200) continue;
    const g = (st.body?.generations || []);
    const ok = g.find(x => x.state === 'ok' && x.img);
    if (ok) {
      const ir = await fetch(ok.img);
      const buf = Buffer.from(await ir.arrayBuffer());
      return { model, scene, buf, worker: ok.worker_name, realModel: ok.model };
    }
    if (g.find(x => x.state === 'faulted' || x.state === 'censored')) return { model, scene, err: 'gen' };
  }
  return { model, scene, err: 'timeout' };
}

const dir = path.join(ROOT, 'data', 'aihorde-models');
fs.mkdirSync(dir, { recursive: true });
for (const m of MODELS) {
  console.log('=== ' + m + ' ===');
  const res = await Promise.all(SCENES.map((s, i) => one(m, s, i)));
  const comps = [];
  for (let i = 0; i < res.length; i++) {
    const x = res[i];
    if (!x.buf) { console.log('  ERR', x.scene, x.err); continue; }
    const fn = m.replace(/[^a-z0-9]+/gi, '_') + '_' + i + '.webp';
    fs.writeFileSync(path.join(dir, fn), x.buf);
    const b = await sharp(x.buf).resize(300, 300, { fit: 'contain', background: '#fff' }).png().toBuffer();
    comps.push({ input: b, left: i * 300, top: 0 });
  }
  if (comps.length) {
    await sharp({ create: { width: 300 * comps.length, height: 300, channels: 3, background: '#ffffff' } }).composite(comps).png().toFile(path.join(dir, 'row_' + m.replace(/[^a-z0-9]+/gi, '_') + '.png'));
    console.log('  row sheet:', 'row_' + m.replace(/[^a-z0-9]+/gi, '_') + '.png');
  }
  for (const x of res) if (x.buf) console.log('  OK', x.scene, '| worker=' + x.worker);
}
