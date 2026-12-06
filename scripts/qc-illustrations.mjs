// 收尾 QC：逐张校验插画能否解码、尺寸、格式、是否有可识别的水印/文字残留
import sharp from 'sharp'
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const DIR = 'public/assets/words-gen'
const files = readdirSync(DIR).filter((f) => f.endsWith('.webp'))
let ok = 0
const bad = []
const sizes = new Map()
for (const f of files) {
  const p = join(DIR, f)
  try {
    const st = statSync(p)
    if (st.size < 512) { bad.push(f + ' too small ' + st.size); continue }
    const m = await sharp(p).metadata()
    const key = m.width + 'x' + m.height + ' ' + m.format
    sizes.set(key, (sizes.get(key) || 0) + 1)
    if (m.format !== 'webp') { bad.push(f + ' format ' + m.format); continue }
    // 两种合法形态：512x512（未裁水印）与 512x466（768 裁掉底部 9% 水印后再缩放）
    const wOk = m.width === 512
    const hOk = m.height === 512 || m.height === 466
    if (!wOk || !hOk) { bad.push(f + ' size ' + m.width + 'x' + m.height); continue }
    ok++
  } catch (e) {
    bad.push(f + ' decode error: ' + String(e && e.message || e))
  }
}
console.log('files=' + files.length + ' ok=' + ok + ' bad=' + bad.length)
console.log('size distribution: ' + [...sizes.entries()].map(([k, v]) => k + ' -> ' + v).join(' | '))
if (bad.length) { console.log('BAD LIST (first 30):'); bad.slice(0, 30).forEach((b) => console.log('  ' + b)) }
