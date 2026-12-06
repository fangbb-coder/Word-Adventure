#!/usr/bin/env node
// 应用场景重写表：把「要求画面出现可读文字/数字」的场景描述换成纯视觉描述。
// 根因：场景描述里写着 “A calendar shows the number thirteen”，
//       图像模型忠实执行 → 拼写题直接送答案（比水印严重得多）。
// 用法: node scripts/apply-scene-rewrites.mjs [--dry-run]
import fs from 'node:fs';

const DRY = process.argv.includes('--dry-run');
const F = 'data/word-scenes.json';
const M = 'data/scene-rewrites.json';
const BACKUP = 'data/word-scenes.backup-before-rewrite.json';

const scenes = JSON.parse(fs.readFileSync(F, 'utf8'));
const map = JSON.parse(fs.readFileSync(M, 'utf8'));
const keys = Object.keys(map);
let changed = 0, missing = [];
for (const k of keys) {
  if (!(k in scenes)) { missing.push(k); continue; }
  if (scenes[k] !== map[k]) { scenes[k] = map[k]; changed++; }
}
if (!DRY) {
  if (!fs.existsSync(BACKUP)) fs.writeFileSync(BACKUP, fs.readFileSync(F, 'utf8'));
  fs.writeFileSync(F, JSON.stringify(scenes, null, 2), 'utf8');
}
console.log((DRY ? '[dry-run] ' : '') + 'rewritten=' + changed + '/' + keys.length + ' notInScenes=' + missing.length);
if (missing.length) console.log('missing: ' + missing.join(', '));
