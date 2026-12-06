#!/usr/bin/env node
// 插画流水线状态汇总（一条命令看清全局）
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'

const OUT = 'public/assets/words-gen'
const files = readdirSync(OUT).filter(f => f.endsWith('.webp'))
const total = files.length
const TARGET = 4362
const since = Date.now() - 60 * 60 * 1000
let lastHour = 0
for (const f of files) {
  try { if (statSync(OUT + '/' + f).mtimeMs > since) lastHour++ } catch {}
}
const tail = (p, n) => { try { return readFileSync(p, 'utf8').trim().split(/\r?\n/).slice(-n) } catch { return [] } }
const collector = tail('collector.log', 6)
const poll = tail('pollinations.log', 4).filter(l => / ok /.test(l))
const cf = tail('cf-gen.log', 3)
const wb = tail('public/assets/words-gen/.image-progress.log', 6)
console.log(JSON.stringify({
  total, target: TARGET, remaining: TARGET - total, lastHour,
  collector: collector.map(l => l.slice(11, 19) + ' ' + l.slice(21)),
  pollinations: poll.map(l => l.slice(11, 19) + ' ' + l.split(' ')[0]),
  cloudflare: cf.map(l => l.slice(0, 90)),
  progressLog: wb
}, null, 1))
