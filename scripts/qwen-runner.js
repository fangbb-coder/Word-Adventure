// 注入千问页面的生图 runner（源码落盘）+ 购买弹窗守卫（积分>0 自动续跑，绝不点「立即购买」）
window.__qwInstall = function (cfg) {
  cfg = Object.assign({
    shard: 0, shards: 3, limit: 300,
    collector: 'http://127.0.0.1:8799', crop: 0,
    timeoutMs: 150000, cooldownMs: 1800000
  }, cfg || {})

  const R = {
    q: [], log: [], errors: [], skipped: [],
    running: false, stop: false, done: 0, pushed: 0,
    quotaHits: 0, techFails: 0, startedAt: Date.now()
  }
  window.__qw = R

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const now = () => new Date().toISOString()
  const say = (m) => {
    const line = now() + ' ' + m
    R.log.push(line)
    if (R.log.length > 300) R.log.shift()
    console.log('[qw] ' + m)
  }

  function closeBuyModal() {
    const cb = document.querySelector('.vip-benefits__close-btn') ||
      Array.from(document.querySelectorAll('button')).find((b) => b.innerText && b.innerText.trim() === '关闭' && b.offsetParent)
    if (cb) { cb.click(); return true }
    return false
  }

  const listImgs = () => Array.from(document.querySelectorAll('img'))
    .map((i) => i.src)
    .filter((s) => s && /quark|aistudio|cdn/.test(s))

  function setPrompt(text) {
    const ta = document.querySelector('textarea')
    if (!ta) return false
    const proto = ta.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set
    setter.call(ta, text)
    ta.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  }

  function findGenerateBtn() {
    const all = Array.from(document.querySelectorAll('button,div,span,a'))
    const hits = all.filter((e) => {
      const t = (e.innerText || '').trim()
      return t.indexOf('立即生成') >= 0 && t.length < 30
    })
    if (!hits.length) return null
    hits.sort((a, b) => a.children.length - b.children.length)
    return hits[0]
  }

  async function pushImage(src, key) {
    const res = await fetch(src, { credentials: 'omit' })
    if (!res.ok) throw new Error('img http ' + res.status)
    const blob = await res.blob()
    const r = await fetch(cfg.collector + '/collect?key=' + encodeURIComponent(key) + '&crop=' + cfg.crop, { method: 'POST', body: blob })
    const t = await r.text()
    if (t.indexOf('saved') !== 0) throw new Error('collector ' + r.status + ' ' + t)
  }

  function quotaExceeded() {
    if (document.querySelector('.vip-benefits__close-btn')) return true
    const t = (document.body.innerText || '').slice(-400)
    return /积分不足|剩余积分\s*0|credit insufficient|额度已用完/i.test(t)
  }

  async function loadQueue() {
    const u = cfg.collector + '/queue?shard=' + cfg.shard + '&shards=' + cfg.shards + '&limit=' + cfg.limit
    const res = await fetch(u)
    const arr = await res.json()
    R.q = Array.isArray(arr) ? arr : []
    say('queue loaded: ' + R.q.length)
  }

  async function one(item) {
    const before = new Set(listImgs())
    if (!setPrompt(item.prompt)) throw new Error('tech: no textarea')
    await sleep(400)
    const btn = findGenerateBtn()
    if (!btn) throw new Error('tech: no generate button')
    btn.click()
    const deadline = Date.now() + cfg.timeoutMs
    let seen = before
    while (Date.now() < deadline) {
      await sleep(2000)
      const cur = listImgs()
      const fresh = cur.filter((s) => !seen.has(s))
      if (fresh.length) {
        await pushImage(fresh[fresh.length - 1], item.key)
        await sleep(4000)
        return true
      }
      seen = new Set(cur)
      if (quotaExceeded()) throw new Error('quota')
    }
    throw new Error('timeout')
  }

  async function loop() {
    while (!R.stop) {
      if (!R.q.length) {
        await loadQueue()
        if (!R.q.length) { say('queue empty, stop'); break }
      }
      const item = R.q.shift()
      let ok = false
      for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
        try {
          ok = await one(item)
          if (ok) { R.done++; R.pushed++; say('pushed ' + item.key) }
        } catch (e) {
          const msg = String((e && e.message) || e)
          if (msg === 'quota') {
            closeBuyModal()
            R.quotaHits++
            say('quota exceeded, cooldown ' + Math.round(cfg.cooldownMs / 60000) + ' min')
            R.q.unshift(item)
            await sleep(cfg.cooldownMs)
            break
          }
          if (msg.indexOf('tech:') === 0) {
            R.techFails = (R.techFails || 0) + 1
            R.q.unshift(item)
            say('technical failure: ' + msg)
            if (R.techFails > 10) { R.stop = true; break }
            await sleep(10000)
            continue
          }
          R.techFails = 0
          R.errors.push({ key: item.key, err: msg })
          say('error ' + item.key + ': ' + msg)
          await sleep(5000)
        }
      }
      if (ok) continue
      if (R.quotaHits && R.stop) break
    }
    R.running = false
    say('loop finished done=' + R.done)
  }

  // 守卫：定期关掉购买弹窗，积分>0 时自动续跑
  if (!window.__qwWatch) {
    window.__qwWatch = setInterval(() => {
      try {
        if (closeBuyModal()) console.log('[qw] closed purchase modal')
        const t = document.body.innerText || ''
        const m = t.match(/双12预热\s*(\d+)/)
        const pts = m ? parseInt(m[1], 10) : 0
        const RR = window.__qw
        if (RR) {
          if (RR.stop) RR.stop = false
          if (pts > 0 && !RR.running && !RR.q.length) { RR.running = true; loadQueue().then(loop) }
        }
      } catch (e) { console.log('[qw] watch err ' + e) }
    }, 600000)
  }

  R.running = true
  loadQueue().then(loop).catch((e) => { say('fatal ' + String(e && e.message || e)); R.running = false })
  return R
}
