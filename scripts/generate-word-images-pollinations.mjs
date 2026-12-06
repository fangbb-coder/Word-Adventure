#!/usr/bin/env node
// Pollinations.ai 无密钥生图流水线
// 限流：每个出口 IP 一个池，45 秒一张。被限流时返回 HTTP 402 或 HTTP 503，
//       两者响应体都是 {"code":"FREE_LIMIT","message":"Free limit reached: 1 image every 45 seconds per IP. Retry after Ns"}
// 节流：锚点是「请求开始时刻」（服务端按收到请求计窗口），失败/被拒不重置窗口，
//       所以被拒后仍按 lastOk + interval 排队，避免空转。
// 多池：--proxy <url> 换出口 IP（Clash / SSH SOCKS）
// 认领：--claim 模式下所有池共享同一份剩余队列（scripts/claim.mjs 原子认领），
//       互不生成同一个词。尾段剩余词的哈希分布极不均，分片模式会让空池空转、重池拖尾，
//       所以尾段统一走认领模式。
import sharp from 'sharp'
import { existsSync, appendFileSync, readFileSync, unlinkSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { initClaims, claimKey, releaseKey } from './claim.mjs'

const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d }
const LIMIT = parseInt(opt('limit', '100000'), 10)
const INTERVAL = parseInt(opt('interval', '46'), 10) * 1000
const PROXY = opt('proxy', '')
const STRIDE = Math.max(1, parseInt(opt('stride', '1'), 10))
const OFFSET = parseInt(opt('offset', '0'), 10)
const CLAIM = args.includes('--claim')
// 种子盐：seed 若只由 key 哈希决定，同一个词每次重跑都会得到逐像素相同的图，
// 返工等于没返工。每次进程启动加一个随机盐，同词不同图。
const SEED_SALT = parseInt(opt('seed-salt', String(Math.floor(Math.random() * 900000) + 100000)), 10)
const OUT = 'public/assets/words-gen'
const LOG = OUT + '/.image-progress.log'

const scenes = JSON.parse(readFileSync('data/word-scenes.json', 'utf8'))
const order = readFileSync('data/doubao-queue.txt', 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h) }
const missing = () => order.filter(k => scenes[k] && !existsSync(OUT + '/' + k + '.webp'))

const STYLE = ' Cute flat-vector cartoon, soft rounded shapes, bright cheerful colours, plain white background, single centred subject, friendly and safe for kids. Absolutely no text, no letters, no numbers, no digits, no writing, no watermark, no signature, no labels.'
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
initClaims()

let todo = CLAIM ? missing() : missing().filter(k => (hash(k) % STRIDE) === OFFSET)
console.log(new Date().toISOString(), '待生成', todo.length, '张', PROXY || 'direct', CLAIM ? 'claim' : ('shard=' + OFFSET + '/' + STRIDE))

async function grab(url) {
  if (!PROXY) {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })
    const ct = r.headers.get('content-type') || ''
    const buf = Buffer.from(await r.arrayBuffer())
    return { status: r.status, ct, buf, hintMs: parseHint(buf) }
  }
  const tmp = OUT + '/.dl-' + process.pid + '-' + Date.now() + '.bin'
  const hdr = OUT + '/.dl-' + process.pid + '.hdr'
  const code = await new Promise((resolve) => {
    const p = spawn('curl.exe', ['-s', '--max-time', '150', '-x', PROXY, '-D', hdr, '-o', tmp, '-w', '%{http_code}', url], { windowsHide: true })
    let out = ''
    p.stdout.on('data', (d) => { out += d })
    p.on('error', () => resolve('0'))
    p.on('close', () => resolve(out.trim()))
  })
  const status = parseInt(code, 10) || 0
  let buf = null
  try { buf = readFileSync(tmp) } catch {}
  try { unlinkSync(tmp) } catch {}
  try { unlinkSync(hdr) } catch {}   // 响应头临时文件也要清，否则会在资源目录里越积越多
  return { status, ct: status === 200 ? 'image/jpeg' : 'application/json', buf, hintMs: parseHint(buf) }
}

// 服务端会给出窗口剩余秒数（响应体 "Retry after 12s" 或响应头 retry-after）
function parseHint(buf) {
  if (!buf || buf.length > 2000) return 0
  const t = buf.toString('utf8', 0, 600)
  const m = t.match(/Retry after (\d+)s/i)
  return m ? parseInt(m[1], 10) * 1000 : 0
}

const isLimited = (r) => {
  if (r.status === 402) return true
  const t = r.buf && r.buf.length < 2000 ? r.buf.toString('utf8', 0, 600) : ''
  return /FREE_LIMIT|free limit/i.test(t)
}

let lastOk = 0
let lastReq = 0
let n = 0

// 返回 'ok' | 'skip' | 'busy' | 'fail'
async function processKey(key) {
  if (existsSync(OUT + '/' + key + '.webp')) return 'skip'
  if (CLAIM && !claimKey(key)) return 'busy'
  try {
    const scene = scenes[key]
    const p = scene.charAt(0).toUpperCase() + scene.slice(1) + '.'
    const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(p + STYLE) +
      '?width=1024&height=1024&nologo=true&model=flux&seed=' + ((hash(key) + SEED_SALT) % 100000)
    // 单词之间：距上次成功至少 INTERVAL，避免撞进限流窗口
    const gap = lastOk + INTERVAL - Date.now()
    if (gap > 0) await sleep(gap)
    let ok = false
    for (let attempt = 1; attempt <= 20 && !ok; attempt++) {
      const minGap = lastReq + 3000 - Date.now()
      if (minGap > 0) await sleep(minGap)
      const reqStart = Date.now()
      lastReq = reqStart
      let r = null
      try {
        r = await grab(url)
      } catch (e) {
        console.log(new Date().toISOString(), key, 'ERR', String(e && e.message || e))
        await sleep(8000)
        continue
      }
      if (isLimited(r)) {
        // 服务端给了窗口剩余秒数就按它等；没给就退避
        const waitMs = r.hintMs ? r.hintMs + 2000 : Math.min(4000 * attempt, 20000)
        console.log(new Date().toISOString(), key, 'LIMITED http=' + r.status + ' hint=' + r.hintMs + 'ms')
        await sleep(Math.max(2000, waitMs))
        continue
      }
      if (r.status !== 200 || !r.buf || r.buf.length < 1000) {
        console.log(new Date().toISOString(), key, 'HTTP', r.status, r.ct)
        await sleep(Math.min(4000 * attempt, 20000))
        continue
      }
      try {
        const m = await sharp(r.buf).metadata()
        const h = Math.round(m.height * 0.91)
        await sharp(r.buf).extract({ left: 0, top: 0, width: m.width, height: h }).resize({ width: 512 }).webp({ quality: 78 }).toFile(OUT + '/' + key + '.webp')
        // 窗口按「请求被服务端接收的时刻」计，所以记请求开始时间，不是写盘完成时间
        lastOk = reqStart
        n++
        appendFileSync(LOG, key + ' ok\n')
        console.log(new Date().toISOString(), key, 'ok', m.width + 'x' + m.height)
        ok = true
      } catch (e) {
        console.log(new Date().toISOString(), key, 'DECODE ERR', String(e && e.message || e))
        await sleep(8000)
      }
    }
    if (!ok) appendFileSync(LOG, key + ' fail\n')
    return ok ? 'ok' : 'fail'
  } finally {
    if (CLAIM) releaseKey(key)
  }
}

let idx = 0
let idle = 0
while (true) {
  if (n >= LIMIT) break
  if (idx >= todo.length) {
    if (!CLAIM) break
    // 认领模式：队列可能被别人清空，也可能被新词补上，等一会儿再扫
    await sleep(30000)
    const fresh = missing()
    if (!fresh.length) {
      // 队列空时不退出：返工清扫会删掉带文字的图，退出后要等守护重启才捡得回来
      idle++
      console.log(new Date().toISOString(), '队列已空，等待新任务', idle + '/40')
      if (idle >= 40) { console.log(new Date().toISOString(), '长期无任务，退出'); break }
      continue
    }
    todo = fresh
    idx = 0
    idle = 0
    continue
  }
  const key = todo[idx++]
  const r = await processKey(key)
  if (r === 'ok') idle = 0
}
console.log(new Date().toISOString(), '本轮结束', n)
