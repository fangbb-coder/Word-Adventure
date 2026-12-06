#!/usr/bin/env node
// 探测 OpenRouter：列出可用模型并筛出支持图像输出的模型。
// 凭据只从 .env.openrouter 读，绝不从命令行/环境变量传入。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = path.join(ROOT, '.env.openrouter');

function readKey() {
  const txt = fs.readFileSync(ENV_FILE, 'utf8');
  const m = txt.match(/^OPENROUTER_API_KEY\s*=\s*(\S+)\s*$/m);
  if (!m) throw new Error('OPENROUTER_API_KEY not found in ' + ENV_FILE);
  return m[1];
}

const KEY = readKey();
const BASE = 'https://openrouter.ai/api/v1';
const UA = 'WordAdventure/1.0 (illustration probe)';

const res = await fetch(BASE + '/models', {
  headers: { Authorization: 'Bearer ' + KEY, 'HTTP-User-Agent': UA },
});
console.log('HTTP', res.status);
const body = await res.json();
if (!res.ok) {
  console.log(JSON.stringify(body).slice(0, 800));
  process.exit(1);
}

const models = body.data || [];
console.log('total models:', models.length);

// 1) 精确找 openrouter/free 路由
const freeRoute = models.filter((m) => m.id === 'openrouter/free');
console.log('openrouter/free in list:', freeRoute.length, JSON.stringify(freeRoute.map((m) => m.id)));

// 2) 支持图像输出的模型（architecture.output_modalities 含 image）
const imgModels = models.filter((m) => {
  const out = m.architecture && Array.isArray(m.architecture.output_modalities) ? m.architecture.output_modalities : [];
  return out.includes('image');
});
console.log('\n=== image-output capable models:', imgModels.length, '===');
for (const m of imgModels) {
  const pricing = m.pricing || {};
  const pimg = Number(pricing.image || 0);
  const ptext = Number(pricing.prompt || 0) + Number(pricing.completion || 0);
  console.log([
    m.id,
    '| out=' + JSON.stringify(m.architecture.output_modalities),
    '| in=' + JSON.stringify(m.architecture.input_modalities),
    '| prompt$' + ptext,
    '| image$' + pimg,
    '| ctx=' + m.context_length,
  ].join(' '));
}

// 2b) 所有 :free 变体模型
const freeVars = models.filter((m) => m.id.endsWith(':free'));
console.log('\n=== :free variants:', freeVars.length, '===');
for (const m of freeVars) {
  const out = m.architecture?.output_modalities || [];
  console.log(m.id, '| out=' + JSON.stringify(out), '| ctx=' + m.context_length);
}

// 2c) 账户额度
try {
  const cr = await fetch(BASE + '/credits', { headers: { Authorization: 'Bearer ' + KEY, 'HTTP-User-Agent': UA } });
  const cb = await cr.json();
  console.log('\n=== credits HTTP', cr.status, '===');
  console.log(JSON.stringify(cb).slice(0, 500));
} catch (e) { console.log('credits err', e.message); }

// 2d) 定价全为 0（真免费）的模型，含图像输出者
const zeroPriced = models.filter((m) => {
  const pr = m.pricing || {};
  const vals = ['prompt','completion','image','request','audio','web_search'].map((k) => Number(pr[k] || 0));
  return vals.every((v) => v === 0);
});
console.log('\n=== fully zero-priced models:', zeroPriced.length, '===');
for (const m of zeroPriced) {
  console.log(m.id, '| out=' + JSON.stringify(m.architecture?.output_modalities || []));
}
const zeroImg = zeroPriced.filter((m) => (m.architecture?.output_modalities || []).includes('image'));
console.log('>>> fully-zero-priced WITH image output:', zeroImg.map((m) => m.id).join(', ') || '(none)');

// 3) 输出到 JSON 供后续脚本使用
fs.writeFileSync(path.join(ROOT, 'data', 'openrouter-models.json'), JSON.stringify({
  fetchedAt: new Date().toISOString(),
  total: models.length,
  imageModels: imgModels.map((m) => ({
    id: m.id,
    name: m.name,
    output_modalities: m.architecture?.output_modalities || [],
    input_modalities: m.architecture?.input_modalities || [],
    pricing: m.pricing || {},
    context_length: m.context_length,
  })),
}, null, 2));
console.log('\nwrote data/openrouter-models.json');
