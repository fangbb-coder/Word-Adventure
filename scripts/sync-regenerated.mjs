#!/usr/bin/env node
// 返工图同步：等被文字污染的图重新生成完毕后，只把这批图同步到线上。
// 教材 JSON 按静态路径引用插画（/assets/words-gen/<key>.webp），换图不需要重建站点。
// 用法: node scripts/sync-regenerated.mjs [--wait-minutes 60]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const WAIT_MIN = parseInt(opt('wait-minutes', '60'), 10);
const DIR = 'public/assets/words-gen';
const LIST = 'data/text-artifacts-removed.json';
const HOST = 'root@43.130.46.61';
const REMOTE_DIR = '/var/www/word-adventure/assets/words-gen/';

if (!fs.existsSync(LIST)) { console.error('no list: ' + LIST); process.exit(2); }
const removed = JSON.parse(fs.readFileSync(LIST, 'utf8'));
const keys = removed.map(r => r.key).filter(Boolean);
console.log('待同步 ' + keys.length + ' 张返工图');

const deadline = Date.now() + WAIT_MIN * 60 * 1000;
let ready = [];
while (Date.now() < deadline) {
  ready = keys.filter(k => fs.existsSync(path.join(DIR, k + '.webp')));
  console.log('已就绪 ' + ready.length + '/' + keys.length);
  if (ready.length === keys.length) break;
  execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Start-Sleep -Seconds 60'], { windowsHide: true });
}
if (!ready.length) { console.error('一张都没生成好，放弃同步'); process.exit(3); }

const files = ready.map(k => path.join(DIR, k + '.webp'));
console.log('上传 ' + files.length + ' 个文件...');
execFileSync('scp.exe', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', ...files, HOST + ':' + REMOTE_DIR],
  { stdio: 'inherit', windowsHide: true });

// 教材 JSON 也要同步：重建后有词条补上了插画引用（插画按静态路径引用，JSON 才是引用方）
const bookDir = 'public/data/textbooks';
const books = fs.readdirSync(bookDir).filter(f => f.endsWith('.json')).map(f => path.join(bookDir, f));
console.log('上传 ' + books.length + ' 个教材 JSON...');
execFileSync('scp.exe', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', ...books, HOST + ':/var/www/word-adventure/data/textbooks/'],
  { stdio: 'inherit', windowsHide: true });

// 校验：远端 md5 与本地一致
const md5 = (f) => execFileSync('node', ['-e', 'const fs=require("fs"),c=require("crypto");console.log(c.createHash("md5").update(fs.readFileSync(process.argv[1])).digest("hex"))', f], { encoding: 'utf8' }).trim();
const bad = [];
const check = (local, remotePath) => {
  const localMd5 = md5(local);
  const out = execFileSync('ssh.exe', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20', HOST, 'md5sum ' + remotePath], { encoding: 'utf8' }).trim();
  const remoteMd5 = (out.split(/\s+/)[0] || '').toLowerCase();
  if (localMd5 !== remoteMd5) bad.push(path.basename(local) + ' local=' + localMd5 + ' remote=' + remoteMd5);
};
for (const f of files) check(f, REMOTE_DIR + path.basename(f));
for (const f of books) check(f, '/var/www/word-adventure/data/textbooks/' + path.basename(f));
if (bad.length) { console.error('校验不一致 ' + bad.length + ' 个:\n' + bad.join('\n')); process.exit(4); }
console.log('同步并校验通过：返工图 ' + ready.length + ' 张 + 教材 JSON ' + books.length + ' 个');
