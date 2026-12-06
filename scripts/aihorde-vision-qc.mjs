#!/usr/bin/env node
// 用 MiniMax 视觉模型（connector__matrix__describe_images）批量筛查插画里有无文字。
// 铁律：画面里不能出现文字（拼写题等于送答案）。
// 输入：AI Horde 的 R2 签名 URL（公网可取，30 分钟内有效）
// 用法: node scripts/aihorde-vision-qc.mjs <url1> [url2 ...]
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const urls = process.argv.slice(2).filter(a => a.startsWith('http'));
if (!urls.length) { console.error('no urls'); process.exit(2); }

const ARGS_FILE = 'data/.vision-args.json';
const results = [];
const BATCH = 8;

for (let i = 0; i < urls.length; i += BATCH) {
  const chunk = urls.slice(i, i + BATCH);
  const image_info = chunk.map(u => ({
    url: u,
    prompt: 'Does this picture contain ANY text, letters, words, numbers, digits, captions, watermarks, logos or signatures anywhere in the image, including small faint text in corners? Answer strictly with JSON: {"has_text": true|false, "text": "<what you see, empty if none>"}',
  }));
  fs.writeFileSync(ARGS_FILE, JSON.stringify({ image_info }), 'utf8');
  try {
    const out = execFileSync('mcode-tools', ['connector', 'call', 'connector__matrix__describe_images', '--args-file', ARGS_FILE], {
      encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true, shell: 'cmd.exe',
    });
    console.log('--- batch ' + (i / BATCH) + ' raw ---');
    console.log(out.slice(0, 3000));
    results.push({ chunk, out });
  } catch (e) {
    const s = String(e && e.stdout ? e.stdout : (e && e.message || e));
    console.log('--- batch ' + (i / BATCH) + ' ERR ---');
    console.log(s.slice(0, 600));
    results.push({ chunk, error: s.slice(0, 300) });
  }
}
fs.writeFileSync('data/vision-qc-raw.json', JSON.stringify(results, null, 2), 'utf8');
console.log('\nwrote data/vision-qc-raw.json');
