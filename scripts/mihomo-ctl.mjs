// 通过 mihomo 的命名管道外部控制器下 HTTP 请求（Clash Verge 把 controller 配在 \.pipe 上）
// 用法: node scripts/mihomo-ctl.mjs --pipe "<pipe>" --path /proxies [--method PUT] [--body "{...}"]
import net from 'node:net'

const args = process.argv.slice(2)
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d }
const PIPE = opt('pipe', '')
const METHOD = opt('method', 'GET')
const PATH = opt('path', '/proxies')
const BODY = opt('body', '')

if (!PIPE) { console.error('missing --pipe'); process.exit(2) }

const payload = BODY ? JSON.stringify(JSON.parse(BODY)) : ''
const req = METHOD + ' ' + PATH + ' HTTP/1.1\r\n' +
  'Host: localhost\r\n' +
  'Connection: close\r\n' +
  (payload ? 'Content-Type: application/json\r\nContent-Length: ' + Buffer.byteLength(payload) + '\r\n' : '') +
  '\r\n' + payload

const sock = net.connect(PIPE)
let buf = ''
let done = false
sock.setTimeout(15000)
sock.on('connect', () => sock.write(req))
sock.on('data', (d) => { buf += d.toString('utf8') })
sock.on('timeout', () => { sock.destroy() })
sock.on('error', (e) => { if (!done) { done = true; console.error('ERR ' + e.message); process.exit(3) } })
sock.on('close', () => {
  if (done) return
  done = true
  const i = buf.indexOf('\r\n\r\n')
  const head = i >= 0 ? buf.slice(0, i) : buf
  const body = i >= 0 ? buf.slice(i + 4) : ''
  console.log(head.split('\r\n')[0])
  if (body) console.log(body)
})
