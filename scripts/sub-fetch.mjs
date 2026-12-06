// 读取 Clash Verge 的当前订阅并统计可用节点（绝不打印订阅 URL / token）
import { readFileSync, writeFileSync } from 'node:fs'

const DIR = 'C:/Users/win11/AppData/Roaming/io.github.clash-verge-rev.clash-verge-rev'
const raw = readFileSync(DIR + '/profiles.yaml', 'utf8')

// profiles.yaml 是 YAML，这里按行粗取 url 字段
const urls = []
for (const line of raw.split(/\r?\n/)) {
  const m = line.match(/^\s*url:\s*['"]?([^'"\s]+)['"]?\s*$/)
  if (m) urls.push(m[1])
}
if (!urls.length) { console.error('no url in profiles.yaml'); process.exit(2) }
console.log('subscription urls found: ' + urls.length)

let saved = 0
for (const u of urls) {
  try {
    const res = await fetch(u, { headers: { 'User-Agent': 'clash-verge/v1.7.7' } })
    if (!res.ok) { console.log('fetch ' + new URL(u).host + ' -> HTTP ' + res.status); continue }
    let body = await res.text()
    let text = body
    const t = body.trim()
    if (!t.includes('proxies:')) {
      // 可能是 base64 订阅
      try { text = Buffer.from(t, 'base64').toString('utf8') } catch {}
    }
    const names = []
    let inProx = false
    for (const line of text.split(/\r?\n/)) {
      if (/^proxies:/.test(line)) { inProx = true; continue }
      if (inProx && /^[A-Za-z-]+:/.test(line)) break
      if (inProx) {
        const m = line.match(/^\s*- name:\s*(.+?)\s*$/)
        if (m) names.push(m[1].replace(/^["']|["']$/g, ''))
      }
    }
    if (!names.length) {
      console.log('fetch ' + new URL(u).host + ' -> no proxies parsed; status=' + res.status + ' ct=' + (res.headers.get('content-type') || '?') + ' len=' + body.length)
      let head = body.slice(0, 120).replace(/[A-Za-z0-9+/=]{40,}/g, '<b64>')
      try { head = Buffer.from(body.trim(), 'base64').toString('utf8').slice(0, 200) } catch {}
      console.log('  head: ' + JSON.stringify(head))
      continue
    }
    saved++
    const safe = 'sub-' + saved + '.yaml'
    writeFileSync('D:/程序/00-active-projects/WordAdventure/data/' + safe, text, 'utf8')
    console.log('fetch ' + new URL(u).host + ' -> ' + names.length + ' proxies -> data/' + safe)
    console.log('  first10: ' + names.slice(0, 10).join(' | '))
  } catch (e) {
    console.log('fetch failed: ' + String(e && e.message || e))
  }
}
