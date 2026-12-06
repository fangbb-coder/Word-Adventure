// 给 mihomo 配置追加 listeners：每个节点一个独立 mixed 端口 -> 每个节点一个独立出口 IP
// 用途：pollinations 的限流是「每 IP 一个池」，多节点 = 多池
// 只追加 listeners，不改动原有规则/分组；生成后用 verge-mihomo -t 校验再重载
import { readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs'

const DIR = 'C:/Users/win11/AppData/Roaming/io.github.clash-verge-rev.clash-verge-rev'
const SRC = DIR + '/clash-verge.yaml'
const DST = DIR + '/clash-verge-mcode.yaml'
const BAK = DIR + '/clash-verge.yaml.bak-mcode'

const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d }
const PORT_BASE = parseInt(opt('port-base', '1085'), 10)

const src = readFileSync(SRC, 'utf8')

// 取出 proxies: 段里的叶子节点名
const lines = src.split(/\r?\n/)
let inProx = false
const nodes = []
for (const l of lines) {
  if (/^proxies:/.test(l)) { inProx = true; continue }
  if (inProx && /^[A-Za-z-]+:/.test(l)) break
  if (inProx) {
    const m = l.match(/^\s*- name:\s*(.+?)\s*$/)
    if (m) nodes.push(m[1].replace(/^["']|["']$/g, ''))
  }
}
if (!nodes.length) { console.error('no leaf nodes found'); process.exit(2) }

// 跳过 "*官网:..." 这类订阅提示节点
const usable = nodes.filter((n) => !n.startsWith('*官网'))
console.log('leaf nodes: ' + usable.length + ' -> ' + usable.join(' | '))

const listeners = usable.map((n, i) => {
  const port = PORT_BASE + i
  return [
    '  - name: mcodepool' + i,
    '    type: mixed',
    '    port: ' + port,
    '    listen: 127.0.0.1',
    '    proxy: "' + n + '"',
    '    udp: false'
  ].join('\n')
}).join('\n')

const block = '\n# mcode: 每节点一个独立出口，用于 pollinations 多池\nlisteners:\n' + listeners + '\n'

const out = src.replace(/\n?listeners:\n[\s\S]*$/, '\n') + block

if (!existsSync(BAK)) copyFileSync(SRC, BAK)
writeFileSync(DST, out, 'utf8')
console.log('written ' + DST + ' (' + out.length + ' bytes)')
console.log('ports: ' + usable.map((n, i) => (PORT_BASE + i) + '=' + n).join(', '))
