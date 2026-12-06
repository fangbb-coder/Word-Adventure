// 注入豆包页面的生图 runner（源码落盘，标签页被自动关闭也不丢）
// 用法：页面里执行 __q7Install({ shard: 0, shards: 3 })
window.__q7Install = function (cfg) {
  cfg = Object.assign({
    shard: 0, shards: 3, limit: 500,
    collector: 'http://127.0.0.1:8799', crop: 1,
    timeoutMs: 150000, cooldownMs: 1800000
  }, cfg || {})

  const R = {
    q: [], log: [], errors: [], skipped: [],
    running: false, stop: false, done: 0, pushed: 0,
    quotaHits: 0, quotaBase: 0, attempts: {}, startedAt: Date.now()
  }
  window.__q7 = R

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const now = () => new Date().toISOString()
  const say = (m) => {
    const line = now() + ' ' + m
    R.log.push(line)
    if (R.log.length > 300) R.log.shift()
    console.log('[q7] ' + m)
  }

  const listImgs = () => Array.from(document.querySelectorAll('img[src*="rc_gen_image"]')).map((i) => i.src)
  const pickBest = (arr) => {
    const c = arr.filter((s) => s.indexOf('cgen') >= 0)
    if (c.length) return c[c.length - 1]
    return arr.length ? arr[arr.length - 1] : null
  }

  function setPrompt(text) {
    const box = document.querySelector('div.tiptap.ProseMirror[contenteditable="true"]')
    if (!box) return false
    box.focus()
    const sel = window.getSelection()
    const range = document.createRange()
    range.selectNodeContents(box)
    sel.removeAllRanges()
    sel.addRange(range)
    const dt = new DataTransfer()
    dt.setData('text/plain', text)
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    return true
  }

  function findSendBtn() {
    let el = document.querySelector('#flow-end-msg-send')
    if (el) return el
    el = document.querySelector('button[data-testid="chat_input_send_button"]')
    if (el) return el
    const btns = Array.from(document.querySelectorAll('button'))
    return btns.find((b) => {
      const t = (b.getAttribute('aria-label') || '') + '|' + (b.getAttribute('data-testid') || '') + '|' + (b.innerText || '')
      return /发送|send/i.test(t)
    }) || null
  }

  function inputHasText() {
    const box = document.querySelector('div.tiptap.ProseMirror[contenteditable="true"]')
    return !!(box && (box.innerText || '').trim().length)
  }

  function tailText(n) {
    return (document.body.innerText || '').slice(-(n || 300))
  }

  const QUOTA_RE = /今日图片生成免费额度已用完/

  async function pushImage(src, key) {
    const res = await fetch(src, { credentials: 'omit' })
    if (!res.ok) throw new Error('img http ' + res.status)
    const blob = await res.blob()
    const r = await fetch(cfg.collector + '/collect?key=' + encodeURIComponent(key) + '&crop=' + cfg.crop, { method: 'POST', body: blob })
    const t = await r.text()
    if (t.indexOf('saved') !== 0) throw new Error('collector ' + r.status + ' ' + t)
  }

  async function loadQueue() {
    const u = cfg.collector + '/queue?shard=' + cfg.shard + '&shards=' + cfg.shards + '&limit=' + cfg.limit
    const res = await fetch(u)
    const arr = await res.json()
    R.q = Array.isArray(arr) ? arr : []
    R.quotaBase = R.q.length
    say('queue loaded: ' + R.q.length + ' words (shard ' + cfg.shard + '/' + cfg.shards + ')')
  }

  async function one(item) {
    const before = new Set(listImgs())
    if (!setPrompt(item.prompt)) throw new Error('tech: no input box')
    await sleep(300)
    const btn = findSendBtn()
    if (!btn) throw new Error('tech: no send button')
    btn.click()
    await sleep(1500)
    if (inputHasText()) throw new Error('tech: send failed (input still filled)')

    const deadline = Date.now() + cfg.timeoutMs
    let seen = before
    let found = null
    while (Date.now() < deadline) {
      await sleep(2000)
      const cur = listImgs()
      const fresh = cur.filter((s) => !seen.has(s))
      if (fresh.length) { found = fresh; seen = new Set(cur); break }
      seen = new Set(cur)
    }
    if (!found) {
      // 同批兄弟图吸收掉，避免被算到下一个词头上
      await sleep(12000)
      return null
    }
    const src = pickBest(found)
    await pushImage(src, item.key)
    // 再等一会儿，把同批兄弟图也标记为已见
    await sleep(6000)
    return src
  }

  async function loop() {
    while (!R.stop) {
      if (!R.q.length) {
        await loadQueue()
        if (!R.q.length) { say('queue empty, stop'); break }
      }
      const item = R.q.shift()
      let ok = false
      let quota = false
      for (let attempt = 1; attempt <= 3 && !ok; attempt++) {
        R.attempts[item.key] = attempt
        try {
          const r = await one(item)
          if (r) { ok = true; R.done++; R.pushed++; say('pushed ' + item.key); break }
          const tail = tailText(300)
          if (QUOTA_RE.test(tail)) { quota = true; break }
          R.techFails = 0
          R.attempts[item.key] = attempt
          say('timeout attempt ' + attempt + ' for ' + item.key)
          await sleep(5000)
        } catch (e) {
          const msg = String((e && e.message) || e)
          if (msg.indexOf('tech:') === 0) {
            R.techFails = (R.techFails || 0) + 1
            say('technical failure: ' + msg)
            R.q.unshift(item)
            if (R.techFails > 10) { R.stop = true; say('too many technical failures, stop'); break }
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
      if (quota) {
        R.quotaHits++
        say('quota exceeded, cooldown ' + Math.round(cfg.cooldownMs / 60000) + ' min')
        R.q.unshift(item)
        await sleep(cfg.cooldownMs)
        continue
      }
      if (!R.skipped.includes(item.key)) R.skipped.push(item.key)
      say('skipped ' + item.key + ' after ' + R.attempts[item.key] + ' attempts')
    }
    R.running = false
    say('loop finished, done=' + R.done + ' pushed=' + R.pushed)
  }

  R.running = true
  loadQueue().then(loop).catch((e) => { say('fatal ' + String(e && e.message || e)); R.running = false })
  return R
}
