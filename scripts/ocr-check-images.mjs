#!/usr/bin/env node
// 对一批图片做 OCR 文字检测，输出含文字的图片清单。
// 用途：插画铁律「画面里不能出现文字」（拼写题等于送答案）。
// 走 mcode-tools connector__tencentdocs__ocr.extract（image_base64，单张 ≤10MB）。
// 用法:
//   node scripts/ocr-check-images.mjs <file-or-dir> [...]        单张/目录
//   node scripts/ocr-check-images.mjs --dir <dir> --out <json>   批量
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d };

function ocrOne(file) {
  const b64 = fs.readFileSync(file).toString('base64');
  const argFile = path.join('data', '.ocr-args.json');
  fs.writeFileSync(argFile, JSON.stringify({ image_base64: b64, extract_type: 'basic' }), 'utf8');
  try {
    const out = execFileSync('mcode-tools', ['connector', 'call', 'connector__tencentdocs__ocr.extract', '--args-file', argFile], {
      encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true,
      shell: 'cmd.exe',
    });
    const j = JSON.parse(out);
    const texts = (j.texts || []).map(s => String(s).trim()).filter(Boolean);
    // OCR 常把纹理误识别为字符，用可打印 ASCII 比例过滤噪声
    const real = texts.filter(t => {
      const alnum = (t.match(/[A-Za-z0-9]/g) || []).length;
      return alnum >= 2 && t.length <= 40;
    });
    return { file, texts: real, all: texts };
  } catch (e) {
    return { file, texts: [], error: String(e && e.stdout ? e.stdout : (e && e.message || e)).slice(0, 200) };
  }
}

let files = [];
const dirMode = opt('dir', '');
if (dirMode) {
  const exts = ['.webp', '.png', '.jpg', '.jpeg'];
  files = fs.readdirSync(dirMode).filter(f => exts.includes(path.extname(f).toLowerCase()))
    .map(f => path.join(dirMode, f));
} else {
  files = args.filter(a => !a.startsWith('--') && fs.existsSync(a) && fs.statSync(a).isFile());
}

const limit = parseInt(opt('limit', '999999'), 10);
files = files.slice(0, limit);

const hits = [];
let i = 0;
for (const f of files) {
  const r = ocrOne(f);
  i++;
  if (r.error) { console.log('[' + i + '/' + files.length + '] ERR', f, r.error); continue; }
  if (r.texts.length) {
    hits.push({ file: f, texts: r.texts });
    console.log('[' + i + '/' + files.length + '] TEXT', path.basename(f), JSON.stringify(r.texts).slice(0, 120));
  } else {
    console.log('[' + i + '/' + files.length + '] clean', path.basename(f));
  }
}
const outFile = opt('out', '');
if (outFile) {
  fs.writeFileSync(outFile, JSON.stringify({ checked: files.length, hits }, null, 2), 'utf8');
  console.log('\nwrote ' + outFile + '  checked=' + files.length + '  withText=' + hits.length);
} else {
  console.log('\nchecked=' + files.length + '  withText=' + hits.length);
}
