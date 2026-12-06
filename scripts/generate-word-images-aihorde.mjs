#!/usr/bin/env node
// AI Horde 匿名免费生图流水线（无密钥，key 为公开的 0000000000）
// 原理：提交异步任务 -> 轮询 /generate/status/<id> -> 拿 generations[].img 的 R2 签名 URL -> 下载 -> 转 512 webp
// 限流：提交 2 次/秒（服务端 x-ratelimit-remaining 头可见），429 时退避重试
// 出图：原生 512x512 webp，无水印（不需要像 pollinations 那样裁底 9%）
// 分片：--stride/--offset 按 key 稳定哈希，与 pollinations 通道互不重叠
import sharp from 'sharp'
import { existsSync, appendFileSync, readFileSync } from 'node:fs'
import { initClaims, claimKey, releaseKey } from './claim.mjs'

const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d }

const CONCURRENCY = Math.max(1, parseInt(opt('concurrency', '12'), 10))
const LIMIT = parseInt(opt('limit', '100000'), 10)
const STRIDE = Math.max(1, parseInt(opt('stride', '1'), 10))
const OFFSET = parseInt(opt('offset', '0'), 10)
const MODELS = opt('models', '').split(',').map(s => s.trim()).filter(Boolean)
const REVERSE = args.includes('--reverse')
const CLAIM = args.includes('--claim')
const OUT = opt('out-dir', 'public/assets/words-gen')
const LOG = OUT + '/.aihorde-progress.log'
const BASE = 'https://aihorde.net/api/v2'
const HEADERS = {
  apikey: '0000000000',
  'Client-Agent': 'wordadventure:1.0:fangbb',
  'Content-Type': 'application/json',
  Accept: 'application/json',
}

const scenes = JSON.parse(readFileSync('data/word-scenes.json', 'utf8'))
const order = readFileSync('data/doubao-queue.txt', 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
const all = order.filter(k => scenes[k] && !existsSync(OUT + '/' + k + '.webp'))
const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h) }
const missing = () => order.filter(k => scenes[k] && !existsSync(OUT + '/' + k + '.webp'))
let todo = all.filter(k => (hash(k) % STRIDE) === OFFSET)
if (CLAIM) todo = all.slice()
initClaims()
// 倒序：从队尾往回做。pollinations 的 7 个 worker 都从队头往前走，
// 这样 AI Horde 做的词 pollinations 还没碰过，两条通道互不重叠。
if (REVERSE) todo.reverse()

const STYLE = ' flat vector cartoon for a children picture book, bold simple shapes, thick clean outlines, bright cheerful colours, plain white background, single centred subject, friendly and safe for kids, no text'
const NEG = 'text, letters, words, numbers, caption, label, signature, watermark, typography, multiple objects, multiple animals, photo, photorealistic, 3d render, dark background, cluttered background, blurry, low quality, deformed, extra limbs, watermark text'

const sleep = (ms) => new Promise(r => setTimeout(r, ms))
console.log(new Date().toISOString(), 'AI Horde 待生成', todo.length, '张  并发', CONCURRENCY, ' shard=' + OFFSET + '/' + STRIDE, MODELS.length ? '模型=' + MODELS.join(',') : '模型=默认')

let lastSubmit = 0
async function api(p, init = {}) {
  const res = await fetch(BASE + p, { ...init, headers: { ...HEADERS, ...(init.headers || {}) } })
  const text = await res.text()
  let body
  try { body = JSON.parse(text) } catch { body = text }
  return { status: res.status, body }
}

async function submit(payload) {
  for (let attempt = 1; attempt <= 30; attempt++) {
    const gap = lastSubmit + 550 - Date.now()
    if (gap > 0) await sleep(gap)
    lastSubmit = Date.now()
    let r
    try { r = await api('/generate/async', { method: 'POST', body: JSON.stringify(payload) }) }
    catch (e) { await sleep(2000 * attempt); continue }
    if (r.status === 202 && r.body && r.body.id) return r.body.id
    if (r.status === 429) { await sleep(700 * attempt); continue }
    if (r.status === 400) { return null } // 参数问题，重试无意义
    await sleep(2000 * attempt)
  }
  return null
}

async function waitResult(id) {
  for (let i = 0; i < 150; i++) {
    await sleep(4000)
    let st
    try { st = await api('/generate/status/' + id) } catch { continue }
    if (st.status !== 200) continue
    const gens = st.body?.generations || []
    const ok = gens.find(g => g.state === 'ok' && g.img)
    if (ok) return ok
    const bad = gens.find(g => g.state === 'faulted' || g.state === 'censored' || g.state === 'csam')
    if (bad) return null
    if (st.body?.done === true && !gens.length) return null
  }
  return null
}

async function handle(key, model) {
  const scene = scenes[key]
  const p = scene.charAt(0).toUpperCase() + scene.slice(1) + STYLE
  const payload = {
    prompt: p,
    negative_prompt: NEG,
    params: {
      sampler_name: 'k_euler_a',
      cfg_scale: 8,
      steps: 24,
      n: 1,
      width: 512,
      height: 512,
      seed: String((hash(key) + Math.floor(Math.random() * 900000000) + 100000000) % 2000000000),
    },
    nsfw: false,
    c2p: true,
    r2: true,
    shared: false,
    ...(model ? { model } : {}),
  }
  const id = await submit(payload)
  if (!id) { console.log(new Date().toISOString(), key, 'SUBMIT FAIL'); appendFileSync(LOG, key + ' submitfail\n'); return false }
  const gen = await waitResult(id)
  if (!gen || !gen.img) { console.log(new Date().toISOString(), key, 'GEN FAIL'); appendFileSync(LOG, key + ' genfail\n'); return false }
  try {
    // R2 签名链接偶尔 fetch 失败，重试两次再放弃
    let ir = null
    for (let t = 1; t <= 3; t++) {
      try { ir = await fetch(gen.img); if (ir.ok) break } catch (e) { ir = null }
      await sleep(2000 * t)
    }
    if (!ir || !ir.ok) throw new Error('img HTTP ' + (ir ? ir.status : 'net'))
    const buf = Buffer.from(await ir.arrayBuffer())
    if (buf.length < 1000) throw new Error('img too small')
    await sharp(buf).resize({ width: 512, height: 512, fit: 'cover' }).webp({ quality: 78 }).toFile(OUT + '/' + key + '.webp')
    appendFileSync(LOG, key + ' ok\n')
    console.log(new Date().toISOString(), key, 'ok', (buf.length / 1024).toFixed(0) + 'KB', 'model=' + gen.model)
    return true
  } catch (e) {
    console.log(new Date().toISOString(), key, 'SAVE ERR', String(e && e.message || e))
    appendFileSync(LOG, key + ' savefail\n')
    return false
  }
}

let n = 0
let idx = 0
let failed = 0
async function worker(wid) {
  while (true) {
    if (n + failed >= LIMIT) return
    if (idx >= todo.length) {
      if (!CLAIM) return
      // 认领模式：词可能被别的通道做完了，或有新词补进来，等一会儿重扫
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
    const model = MODELS.length ? MODELS[i % MODELS.length] : ''
    let ok = false
    try {
      for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
        try {
          ok = await handle(key, model)
        } catch (e) {
          // 单个词出错不能带崩整个进程（之前 handle 里的一个笔误让 Promise.all 拒绝，进程反复重启）
          console.log(new Date().toISOString(), key, 'EXC', String(e && e.message || e))
          ok = false
        }
        if (!ok) await sleep(3000 * attempt)
      }
    } finally {
      if (CLAIM) releaseKey(key)
    }
    if (ok) n++; else failed++
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, (_, w) => worker(w)))
console.log(new Date().toISOString(), 'AI Horde 本轮结束 成功=' + n + ' 失败=' + failed)
