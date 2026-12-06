#!/usr/bin/env node
// agnes-ai API Hub 图像模型通道（免费档）
// 端点：POST https://apihub.agnes-ai.com/v1/images/generations
//   body: { model, prompt, n, size }  -> { data: [{ url }], task_id }
// 配额：免费用户速率限制很严（实测并发 4 只有 1 张过，其余 429 "API rate limit for free users"），
//   所以这里用低并发 + 429 冷却重试，当补充通道用，不指望它当主力。
// 凭据只从 .env.agnes 读。
import sharp from 'sharp'
import { existsSync, appendFileSync, readFileSync } from 'node:fs'
import { initClaims, claimKey, releaseKey } from './claim.mjs'

const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d }

const MODEL = opt('model', 'agnes-image-2.5-flash')
const CONCURRENCY = Math.max(1, parseInt(opt('concurrency', '1'), 10))
const LIMIT = parseInt(opt('limit', '100000'), 10)
const REVERSE = args.includes('--reverse')
const CLAIM = args.includes('--claim')
const COOLDOWN_MS = parseInt(opt('cooldown', '60'), 10) * 1000
const OUT = 'public/assets/words-gen'
const LOG = OUT + '/.agnes-progress.log'
const BASE = 'https://apihub.agnes-ai.com/v1'

const KEY = (readFileSync('.env.agnes', 'utf8').match(/AGNES_API_KEY\s*=\s*(\S+)/) || [])[1]
if (!KEY) { console.error('missing AGNES_API_KEY in .env.agnes'); process.exit(2) }

const scenes = JSON.parse(readFileSync('data/word-scenes.json', 'utf8'))
const order = readFileSync('data/doubao-queue.txt', 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
const all = order.filter(k => scenes[k] && !existsSync(OUT + '/' + k + '.webp'))
const missing = () => order.filter(k => scenes[k] && !existsSync(OUT + '/' + k + '.webp'))
const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h) }
let todo = all.slice()
if (REVERSE) todo.reverse()
initClaims()

const STYLE = ', flat vector cartoon for a children picture book, bold simple shapes, thick clean outlines, bright cheerful colours, plain white background, single centred subject, friendly and safe for kids, absolutely no text, no letters, no words, no numbers, no watermark, no signature'

const sleep = (ms) => new Promise(r => setTimeout(r, ms))
console.log(new Date().toISOString(), 'agnes 待生成', todo.length, '张  模型', MODEL, ' 并发', CONCURRENCY, REVERSE ? '(reverse)' : '')

async function gen(key) {
  const scene = scenes[key]
  const prompt = scene.charAt(0).toUpperCase() + scene.slice(1) + STYLE
  const res = await fetch(BASE + '/images/generations', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, prompt, n: 1, size: '1024x1024' }),
  })
  if (!res.ok) {
    const t = await res.text()
    const limited = res.status === 429
    return { limited, err: 'HTTP ' + res.status + ' ' + t.slice(0, 160) }
  }
  const j = await res.json()
  const im = (j.data || [])[0]
  let buf = null
  if (im && im.url) {
    const ir = await fetch(im.url)
    if (!ir.ok) return { limited: false, err: 'img HTTP ' + ir.status }
    buf = Buffer.from(await ir.arrayBuffer())
  } else if (im && im.b64_json) {
    buf = Buffer.from(im.b64_json, 'base64')
  }
  if (!buf || buf.length < 2000) return { limited: false, err: 'no image payload' }
  // 1024x1024 -> 512x512 webp，与其它通道一致
  await sharp(buf).resize({ width: 512, height: 512, fit: 'cover' }).webp({ quality: 78 }).toFile(OUT + '/' + key + '.webp')
  return { ok: true, bytes: buf.length }
}

let n = 0
let idx = 0
let cooldownUntil = 0
async function worker() {
  while (true) {
    if (n >= LIMIT) return
    if (idx >= todo.length) {
      if (!CLAIM) return
      await sleep(30000)
      const fresh = missing()
      if (!fresh.length) { console.log(new Date().toISOString(), '队列已空，等待新任务'); continue }
      todo = fresh
      if (REVERSE) todo.reverse()
      idx = 0
      continue
    }
    const i = idx++
    const key = todo[i]
    if (existsSync(OUT + '/' + key + '.webp')) continue
    if (CLAIM && !claimKey(key)) continue
    const gap = cooldownUntil - Date.now()
    if (gap > 0) await sleep(gap)
    try {
      const r = await gen(key)
      if (r.ok) {
        n++
        appendFileSync(LOG, key + ' ok\n')
        console.log(new Date().toISOString(), key, 'ok', (r.bytes / 1024).toFixed(0) + 'KB')
      } else {
        if (r.limited) {
          cooldownUntil = Date.now() + COOLDOWN_MS
          console.log(new Date().toISOString(), key, 'RATE LIMITED, cooldown', COOLDOWN_MS / 1000 + 's')
          await sleep(COOLDOWN_MS)
        } else {
          console.log(new Date().toISOString(), key, 'ERR', r.err)
          appendFileSync(LOG, key + ' err\n')
          await sleep(3000)
        }
      }
    } catch (e) {
      console.log(new Date().toISOString(), key, 'EXC', String(e && e.message || e))
      await sleep(5000)
    } finally {
      if (CLAIM) releaseKey(key)
    }
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()))
console.log(new Date().toISOString(), 'agnes 本轮结束 成功=' + n)
