#!/usr/bin/env node
// 词段分配器：按 data/doubao-queue.txt 顺序发号，避免多通道重复抢同一个词
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import sharp from 'sharp'

const queue = readFileSync('data/doubao-queue.txt', 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
const scenes = JSON.parse(readFileSync('data/word-scenes.json', 'utf8'))
const CURSOR = 'data/alloc-cursor.json'
const STYLE = ' Cute flat-vector cartoon, soft rounded shapes, bright cheerful colours, plain white background, single centred subject, friendly and safe for kids. The picture must contain absolutely no writing: no letters, no words, no numbers, no caption, no label, no signature, no watermark, no typography of any kind.'
const count = parseInt(process.argv[2] || '100', 10)
const outFile = process.argv[3]
let cursor = existsSync(CURSOR) ? JSON.parse(readFileSync(CURSOR, 'utf8')).cursor : 850

const picked = []
while (picked.length < count && cursor < queue.length) {
  const key = queue[cursor]
  cursor++
  if (!scenes[key]) continue
  const exists = existsSync('public/assets/words-gen/' + key + '.webp')
  if (exists) continue
  const scene = scenes[key]
  picked.push({ key, prompt: scene.charAt(0).toUpperCase() + scene.slice(1) + '.' + STYLE })
}
writeFileSync(CURSOR, JSON.stringify({ cursor }, null, 2))
if (outFile) writeFileSync(outFile, JSON.stringify(picked))
console.log(JSON.stringify({ cursor, count: picked.length, first: picked[0] && picked[0].key, last: picked[picked.length - 1] && picked[picked.length - 1].key }))
