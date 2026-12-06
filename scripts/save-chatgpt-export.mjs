import sharp from 'sharp'
import { readFileSync } from 'node:fs'
const items = JSON.parse(readFileSync('data/cg-export.json', 'utf8'))
const prompts = JSON.parse(readFileSync('data/doubao-prompts.json', 'utf8'))
const norm = (s) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase()
const byFull = new Map(), byScene = new Map()
for (const [key, p] of Object.entries(prompts)) {
  byFull.set(norm(p), key)
  const m = /illustration of a scene:\s*(.+?)\.\./s.exec(p)
  if (m) byScene.set(norm(m[1]), key)
}
function sceneOf(t) {
  const m = /illustration of a scene:\s*(.+?)\.\./s.exec(t)
  return m ? norm(m[1]) : ''
}
function resolve(text) {
  const t = norm(text)
  if (!t) return null
  if (byFull.has(t)) return byFull.get(t)
  const sc = sceneOf(t)
  if (sc) {
    if (byScene.has(sc)) return byScene.get(sc)
    for (const [k, v] of byScene) {
      const n = Math.min(k.length, sc.length)
      if (n >= 40 && k.slice(0, n) === sc.slice(0, n)) return v
    }
  }
  return null
}
let ok = 0, miss = 0
const seenB64 = new Set()
for (const it of items) {
  if (!it.b64) continue
  const sig = it.b64.slice(0, 80)
  if (seenB64.has(sig)) continue
  seenB64.add(sig)
  const key = resolve(it.scene)
  const buf = Buffer.from(it.b64, 'base64')
  if (!key) { console.log('UNMATCHED |', sceneOf(norm(it.scene)).slice(0, 120)); miss++; continue }
  await sharp(buf).resize({ width: 512 }).webp({ quality: 82 }).toFile('public/assets/words-gen/' + key + '.webp')
  console.log('saved', key, buf.length + 'B')
  ok++
}
console.log('完成', ok, '未匹配', miss)
