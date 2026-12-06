#!/usr/bin/env node
// 受控复测：只用 stable_diffusion + 强化负面提示词，检查文字伪影出现率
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

const NEG = 'text, letters, letters and numbers, words, alphabet, writing, font, typography, caption, label, subtitle, sign, signature, watermark, logo, ui, interface, book cover, poster, multiple objects, multiple animals, photo, photorealistic, realistic, 3d render, sketch, dark background, cluttered background, blurry, low quality, deformed, extra limbs, extra fingers';

const SCENES = [
  'a kilogram weight scale with a red ball on it',
  'a golden necklace with a blue gem pendant',
  'children sitting around a classroom table with a teacher',
  'a giraffe and a small map of Africa',
  'a long road between green hills',
  'a panda wearing an orange jacket in the snow',
  'a boy reading a book in a green park',
  'a girl blowing bubbles with a pink wand',
  'a red kitchen kettle on a wooden table',
  'a green frog sitting on a lily pad',
  'a yellow taxi driving on a city street',
  'a stack of colorful building blocks',
];

let lastSubmit = 0;
async function submit(payload) {
  for (let a = 1; a <= 30; a++) {
    const gap = lastSubmit + 550 - Date.now();
    if (gap > 0) await sleep(gap);
    lastSubmit = Date.now();
    const r = await api('/generate/async', { method: 'POST', body: JSON.stringify(payload) });
    if (r.status === 202 && r.body?.id) return r.body.id;
    if (r.status === 429) { await sleep(700 * a); continue; }
    if (r.status === 400) return null;
    await sleep(2000 * a);
  }
  return null;
}

async function one(scene, i) {
  const id = await submit({
    prompt: scene + ', flat vector cartoon for a children picture book, bold simple shapes, thick clean outlines, bright cheerful colours, plain white background, single centred subject, friendly and safe for kids, absolutely no writing of any kind',
    negative_prompt: NEG,
    params: { sampler_name: 'k_euler_a', cfg_scale: 8, steps: 24, n: 1, width: 512, height: 512, seed: String(1000 + i * 7919) },
    nsfw: false, c2p: true, r2: true, shared: false,
    model: 'stable_diffusion',
  });
  if (!id) return { scene, err: 'submit' };
  for (let k = 0; k < 150; k++) {
    await sleep(4000);
    const st = await api('/generate/status/' + id);
    if (st.status !== 200) continue;
    const g = (st.body?.generations || []);
    const ok = g.find(x => x.state === 'ok' && x.img);
    if (ok) {
      const ir = await fetch(ok.img);
      const buf = Buffer.from(await ir.arrayBuffer());
      return { scene, buf, model: ok.model };
    }
    if (g.find(x => x.state === 'faulted' || x.state === 'censored')) return { scene, err: 'gen' };
  }
  return { scene, err: 'timeout' };
}

const dir = path.join(ROOT, 'data', 'aihorde-text');
fs.mkdirSync(dir, { recursive: true });
const res = await Promise.all(SCENES.map((s, i) => one(s, i)));
const comps = [];
let okc = 0;
for (let i = 0; i < res.length; i++) {
  const x = res[i];
  if (!x.buf) { console.log('ERR', x.scene, x.err); continue; }
  okc++;
  fs.writeFileSync(path.join(dir, 't' + i + '.webp'), x.buf);
  const b = await sharp(x.buf).resize(300, 300, { fit: 'contain', background: '#fff' }).png().toBuffer();
  comps.push({ input: b, left: (i % 4) * 300, top: Math.floor(i / 4) * 300 });
}
console.log('success', okc + '/' + SCENES.length);
if (comps.length) await sharp({ create: { width: 1200, height: 300 * Math.ceil(comps.length / 4), channels: 3, background: '#ffffff' } }).composite(comps).png().toFile(path.join(dir, '_sheet.png'));
console.log('sheet:', path.join(dir, '_sheet.png'));
