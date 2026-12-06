#!/usr/bin/env node
// 插画视觉质检：检测画面里是否出现文字（违反「画面无文字」铁律 —— 拼写题等于送答案）
// 流程：本地图片 -> mcode-tools upload_temp_url -> connector__matrix__describe_images 批量判读
//
// 已知限制：连接器一次返回的结果数会随批大小下降（batch>12 会丢结果），
// 所以这里对「返回条数 < 提交条数」的批次自动二分重试，保证不漏检。
//
// 并行：--shard N --shards M 把文件列表切片，多进程各跑一片。
// 每个进程用独立的 args 临时文件（以前共用 data/.vision-args.json，
// 两个进程并发时会互相覆盖参数，导致连接器收到别的进程的图、判读极慢）。
// 断点：结果逐条追加到 data/qc-shard-<N>.jsonl，重跑时自动跳过已判读的文件。
//
// 用法:
//   node scripts/vision-qc.mjs --dir <dir> [--out json] [--limit N] [--batch N] [--shard N] [--shards M]
import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileP = promisify(execFile);
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };

const DIR = opt('dir', '');
const OUT = opt('out', '');
const LIMIT = parseInt(opt('limit', '999999'), 10);
const BATCH = parseInt(opt('batch', '8'), 10);
const SHARD = parseInt(opt('shard', '0'), 10);
const SHARDS = Math.max(1, parseInt(opt('shards', '1'), 10));
const PROMPT = opt('prompt',
  'Look at this picture for a children flashcards app. Does it contain ANY text, letters, words, numbers, digits, captions, watermarks, logos, signatures or UI elements anywhere in the image, including small or faint text in the corners or on objects? Answer with JSON only: {"has_text": true or false, "text": "<the text you can read, empty string if none>"}');

if (!DIR || !fs.existsSync(DIR)) { console.error('need --dir <existing dir>'); process.exit(2); }

const exts = ['.webp', '.png', '.jpg', '.jpeg'];
const allFiles = fs.readdirSync(DIR).filter(f => exts.includes(path.extname(f).toLowerCase())).sort();
const files = allFiles.filter((_, i) => i % SHARDS === SHARD).slice(0, LIMIT);

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const ARGS_FILE = 'data/.vision-args-' + process.pid + '.json';
const JSONL = 'data/qc-shard-' + SHARD + '.jsonl';

function sh(cmd, argv) {
  return execFileSync(cmd, argv, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true, shell: 'cmd.exe' });
}

async function uploadTempUrl(file) {
  // 必须带 shell:'cmd.exe'：mcode-tools 在 PATH 上是 .cmd shim，execFile 不带 shell 解析不到（ENOENT）
  const { stdout } = await execFileP('mcode-tools', ['upload_temp_url', file],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true, shell: 'cmd.exe' });
  const up = JSON.parse(stdout);
  return { url: up.temp_url, mime_type: up.mime_type || 'image/webp' };
}

async function callVision(imageInfo) {
  fs.writeFileSync(ARGS_FILE, JSON.stringify({ image_info: imageInfo }), 'utf8');
  const { stdout } = await execFileP('mcode-tools', ['connector', 'call', 'connector__matrix__describe_images', '--args-file', ARGS_FILE],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true, shell: 'cmd.exe' });
  const j = JSON.parse(stdout);
  return j.results || [];
}

// 上传并发（每个都是独立子进程），避免 8 张串行上传拖慢整批
async function uploadMany(list) {
  const out = [];
  const CONC = 4;
  let idx = 0;
  async function run() {
    while (true) {
      const i = idx++;
      if (i >= list.length) return;
      try { out.push({ file: list[i].file, info: await uploadTempUrl(list[i].file) }); }
      catch (err) { console.log('UPLOAD FAIL', list[i].file, String(err && err.message || err).slice(0, 100)); }
    }
  }
  await Promise.all(Array.from({ length: CONC }, () => run()));
  return out;
}

// 返回 {file, hasText, text} 数组；条数不足会二分重试
async function judge(entries, depth = 0) {
  if (!entries.length) return [];
  const ups = await uploadMany(entries);
  const imageInfo = ups.map(u => ({ url: u.info.url, prompt: PROMPT, mime_type: u.info.mime_type }));
  const mapped = ups.map(u => u.file);
  if (!imageInfo.length) return [];

  let res;
  try {
    res = await callVision(imageInfo);
  } catch (err) {
    // 连接器把错误写在 stderr，不在 stdout；只取 stdout 会把真正原因丢掉
    const s = String((err && (err.stderr || err.stdout)) || (err && err.message) || err);
    const rateLimited = /rate limit|too many requests|\b429\b/i.test(s);
    if (rateLimited && depth < 4) {
      // 限流时绝不能二分拆批：1 次调用会变成 3 次，越限越快。
      // 等几秒后原样重试同一批。
      await sleep(4000 * (depth + 1));
      return judge(entries, depth + 1);
    }
    if (imageInfo.length > 1) {
      const mid = Math.ceil(imageInfo.length / 2);
      const a = await judge(entries.slice(0, mid), depth + 1);
      const b = await judge(entries.slice(mid), depth + 1);
      return a.concat(b);
    }
    console.log('CALL ERR', entries[0].file, s.slice(0, 160));
    return [{ file: entries[0].file, hasText: false, text: '', err: true }];
  }

  if (res.length < imageInfo.length && imageInfo.length > 1) {
    const mid = Math.ceil(imageInfo.length / 2);
    const a = await judge(entries.slice(0, mid), depth + 1);
    const b = await judge(entries.slice(mid), depth + 1);
    return a.concat(b);
  }

  const out = [];
  for (let k = 0; k < imageInfo.length; k++) {
    const file = mapped[k];
    const r = res[k];
    if (!r || !r.success) { out.push({ file, hasText: false, text: '', err: true }); continue; }
    const desc = String(r.description || '');
    let hasText = false;
    let text = '';
    const m = desc.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        const o = JSON.parse(m[0]);
        hasText = !!o.has_text;
        text = String(o.text || '');
      } catch { /* 落到下面的启发式 */ }
    }
    if (!m) {
      hasText = /\b(yes|true)\b/i.test(desc) && /text|letter|word|number|digit/i.test(desc);
      text = desc.slice(0, 120);
    }
    out.push({ file, hasText, text });
  }
  return out;
}

// 断点续跑：已判读过的文件跳过。
// 注意要读「所有」分片的 jsonl，而不是只读本片 —— 否则返工重生成的图
// （被清扫脚本从 jsonl 里摘掉后）可能因为分片归属变化而被重复判读，
// 或者反过来被当成已检而漏检。
const done = new Set();
for (const f of fs.readdirSync('data')) {
  if (!/^qc-shard-\d+\.jsonl$/.test(f)) continue;
  for (const line of fs.readFileSync(path.join('data', f), 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { const o = JSON.parse(line); if (o.file) done.add(path.basename(o.file)); } catch {}
  }
}
const todo = files.filter(f => !done.has(f));
console.log('shard ' + SHARD + '/' + SHARDS + '  本片 ' + files.length + ' 张，已判读 ' + done.size + ' 张，待判读 ' + todo.length + ' 张');

const hits = [];
let checked = 0;
let failed = 0;
const BATCH_SAFE = Math.min(BATCH, 8);
const outStream = fs.createWriteStream(JSONL, { flags: 'a' });

for (let i = 0; i < todo.length; i += BATCH_SAFE) {
  const chunk = todo.slice(i, i + BATCH_SAFE).map(f => ({ file: path.join(DIR, f) }));
  let res = [];
  try {
    res = await judge(chunk);
  } catch (e) {
    // 单批失败不能带崩整个分片（之前一个未定义的 sleep 就让 7 个分片直接退出）
    console.log('BATCH ERR', String(e && e.message || e).slice(0, 200));
    await sleep(5000);
    continue;
  }
  for (const r of res) {
    if (r.err) { failed++; continue; }
    checked++;
    const line = JSON.stringify({ file: path.basename(r.file), hasText: r.hasText, text: r.text });
    outStream.write(line + '\n');
    if (r.hasText) {
      hits.push({ file: r.file, text: r.text });
      console.log('TEXT', path.basename(r.file), JSON.stringify(r.text).slice(0, 140));
    } else {
      console.log('clean', path.basename(r.file));
    }
  }
  if ((i / BATCH_SAFE) % 20 === 0) console.log('...progress ' + checked + '/' + todo.length);
}
outStream.end();
console.log('shard ' + SHARD + ' done checked=' + checked + ' failed=' + failed + ' withText=' + hits.length);
