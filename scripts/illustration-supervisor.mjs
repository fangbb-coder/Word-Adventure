import { spawn, execFile } from 'node:child_process'
import { openSync, statSync, existsSync, readFileSync } from 'node:fs'
import net from 'node:net'

// 插画流水线守护：4 个 pollinations 出口池 + 2 条 SSH 隧道 + 本地收集服务 + Cloudflare 额度守护
// 任何一环退出或长时间不出图都会自动拉起
const WD = 'D:/程序/00-active-projects/WordAdventure'
const GEN = 'scripts/generate-word-images-pollinations.mjs'
const MIHOMO_DIR = 'C:/Users/win11/AppData/Roaming/io.github.clash-verge-rev.clash-verge-rev'
const MIHOMO_CFG = MIHOMO_DIR + '/clash-verge-mcode.yaml'

const WORKERS = [
  { name: 'p0', proxy: '', shard: 0, log: 'pollinations-p0.log' },
  { name: 'p1', proxy: 'http://127.0.0.1:7897', shard: 1, log: 'pollinations-p1.log' },
  { name: 'p2', proxy: 'socks5h://127.0.0.1:1081', shard: 2, log: 'pollinations-p2.log' },
  { name: 'p3', proxy: 'socks5h://127.0.0.1:1082', shard: 3, log: 'pollinations-p3.log' },
  { name: 'p4', proxy: 'http://127.0.0.1:1087', shard: 4, log: 'pollinations-p4.log' },
  { name: 'p5', proxy: 'http://127.0.0.1:1090', shard: 5, log: 'pollinations-p5.log' },
  { name: 'p6', proxy: 'http://127.0.0.1:1091', shard: 6, log: 'pollinations-p6.log' }
]
const TUNNELS = [
  { port: 1081, host: '43.130.46.61' },
  { port: 1082, host: '39.107.111.43' }
]
// 额外免费通道（都从队尾倒序取词，与 pollinations 的队头不重叠）
const EXTRA = [
  // aihorde 收尾阶段停用：它用的是图库模型，出图带 VectorStock/alamy/dreamstime 水印。
  // 需要时把下面这行放开即可（速率很快，但会污染「画面无文字」铁律）。
  // { name: 'aihorde', script: 'scripts/generate-word-images-aihorde.mjs', args: ['--concurrency', '8', '--reverse', '--claim'], log: 'aihorde.log' },
  { name: 'agnes', script: 'scripts/generate-word-images-agnes.mjs', args: ['--concurrency', '2', '--reverse', '--cooldown', '30', '--claim'], log: 'agnes.log' }
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const say = (m) => console.log(new Date().toISOString(), m)

function portOpen(port) {
  return new Promise((res) => {
    const s = net.connect({ host: '127.0.0.1', port })
    s.setTimeout(2000)
    let done = false
    const finish = (v) => { if (done) return; done = true; s.destroy(); res(v) }
    s.on('connect', () => finish(true))
    s.on('error', () => finish(false))
    s.on('timeout', () => finish(false))
  })
}

function spawnLog(cmd, args, logPath, extraEnv) {
  const fd = openSync(logPath, 'a')
  const child = spawn(cmd, args, {
    cwd: WD,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', fd, fd],
    env: extraEnv ? Object.assign({}, process.env, extraEnv) : process.env
  })
  child.unref()
  return child
}

const kids = new Map()

// 每池的请求间隔可单独调（data/pool-config.json），用于实测最优间隔
function poolInterval(name) {
  try {
    const cfg = JSON.parse(readFileSync(WD + '/data/pool-config.json', 'utf8'))
    const v = parseInt(cfg[name], 10)
    if (v >= 20 && v <= 180) return v
  } catch {}
  return 46
}

function startWorker(w) {
  // --claim：所有池共享同一份剩余队列（原子认领），尾段不再因哈希分片不均而空转
  const args = [GEN, '--interval', String(poolInterval(w.name)), '--claim']
  if (w.proxy) args.push('--proxy', w.proxy)
  const child = spawnLog('node', args, WD + '/' + w.log)
  kids.set(w.name, { kind: 'worker', child, log: WD + '/' + w.log })
  say('worker ' + w.name + ' started pid=' + child.pid + ' proxy=' + (w.proxy || 'direct'))
  child.on('exit', (code) => {
    say('worker ' + w.name + ' exited code=' + code)
    // 该分片可能已经跑空（worker 打印「待生成 0 张」后立刻退出）。
    // 直接 10 秒后重拉会形成「起来->没活->退出」死循环，白白刷进程。
    // 这里读 worker 日志最后一行判断：分片为空就等久一点再看。
    const idle = (() => {
      try {
        const lines = readFileSync(WD + '/' + w.log, 'utf8').trim().split(/\r?\n/)
        return lines.slice(-3).some(l => /待生成 0 张/.test(l))
      } catch { return false }
    })()
    const wait = idle ? 120000 : 10000
    if (idle) say('worker ' + w.name + ' shard empty, back off ' + (wait / 1000) + 's')
    setTimeout(() => {
      const cur = kids.get(w.name)
      if (cur && cur.child === child) startWorker(w)
    }, wait)
  })
}

function startTunnel(t) {
  const args = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=30',
    '-o', 'ServerAliveCountMax=3', '-N', '-D', '127.0.0.1:' + t.port, 'root@' + t.host]
  const child = spawnLog('ssh', args, WD + '/tunnel-' + t.port + '.log')
  kids.set('t' + t.port, { kind: 'tunnel', child })
  say('tunnel ' + t.host + ':' + t.port + ' started pid=' + child.pid)
  child.on('exit', (code) => {
    say('tunnel ' + t.host + ' exited code=' + code)
    setTimeout(async () => {
      if (await portOpen(t.port)) { say('tunnel port ' + t.port + ' still served, skip respawn'); return }
      const cur = kids.get('t' + t.port)
      if (cur && cur.child === child) startTunnel(t)
    }, 5000)
  })
}

function startCloudflare() {
  let steps = '2'
  try { steps = readFileSync(WD + '/data/cf-steps.txt', 'utf8').trim() || '2' } catch {}
  const child = spawnLog('node',
    ['scripts/generate-word-images.mjs', '--provider', 'cloudflare', '--wait-on-quota', '30', '--max-minutes', '1440', '--concurrency', '2'],
    WD + '/cf-gen.log',
    { IMAGE_CF_STEPS: steps })
  kids.set('cf', { kind: 'cf', child })
  say('cloudflare daemon started pid=' + child.pid + ' steps=' + steps)
  child.on('exit', (code) => {
    say('cloudflare daemon exited code=' + code)
    setTimeout(() => {
      const cur = kids.get('cf')
      if (cur && cur.child === child) startCloudflare()
    }, 10000)
  })
}

function startExtra(e) {
  const child = spawnLog('node', [e.script, ...e.args], WD + '/' + e.log)
  kids.set(e.name, { kind: 'extra', child, log: WD + '/' + e.log })
  say('extra channel ' + e.name + ' started pid=' + child.pid)
  child.on('exit', (code) => {
    say('extra channel ' + e.name + ' exited code=' + code)
    setTimeout(() => {
      const cur = kids.get(e.name)
      if (cur && cur.child === child) startExtra(e)
    }, 15000)
  })
}

// 守护重启时会留下上一任的孤儿（CF 守护、SSH 隧道），必须先清掉再起，
// 否则会出现两个 CF 守护抢同一份额度、两个 ssh 抢同一端口
function ps(cmd) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-Command', cmd], { windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => resolve(stdout || ''))
  })
}

async function killOrphans() {
  const cmd = "$ErrorActionPreference='SilentlyContinue'; Get-CimInstance Win32_Process | Where-Object { ($_.Name='node.exe' -and $_.CommandLine -like '*generate-word-images.mjs*--provider*cloudflare*') -or ($_.Name='node.exe' -and $_.CommandLine -like '*generate-word-images-pollinations.mjs*') -or ($_.Name='node.exe' -and $_.CommandLine -like '*generate-word-images-aihorde.mjs*') -or ($_.Name='node.exe' -and $_.CommandLine -like '*generate-word-images-agnes.mjs*') -or ($_.Name='ssh.exe' -and $_.CommandLine -like '*-D 127.0.0.1:108*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; $_.ProcessId }"
  const out = (await ps(cmd)).trim()
  if (out) say('killed orphans: ' + out.replace(/\s+/g, ','))
  await sleep(1500)
}

function logAgeMs(path) {
  try { return Date.now() - statSync(path).mtimeMs } catch { return Infinity }
}

// mihomo 的每节点 listener（1087/1090/1091）一旦随 Clash Verge 重启而消失，
// 走命名管道把带 listeners 的配置热重载回去
function mihomoPipe() {
  try {
    const txt = readFileSync(MIHOMO_CFG, 'utf8')
    const m = txt.match(/external-controller-pipe:\s*(\S+)/)
    return m ? m[1] : ''
  } catch { return '' }
}

async function ensureListeners() {
  for (const p of [1087, 1090, 1091]) {
    if (!(await portOpen(p))) {
      const pipe = mihomoPipe()
      if (!pipe) return
      say('mihomo listener port ' + p + ' missing, reloading listeners')
      const body = JSON.stringify({ path: MIHOMO_CFG })
      spawnLog('node', ['scripts/mihomo-ctl.mjs', '--pipe', pipe, '--method', 'PUT', '--path', '/configs?force=true', '--body', body], WD + '/mihomo-reload.log')
      return
    }
  }
}

async function ensureCollector() {
  if (await portOpen(8799)) return
  const c = spawnLog('node', ['collector.local.mjs'], WD + '/collector.log')
  say('collector restarted pid=' + c.pid)
  c.on('exit', () => { setTimeout(ensureCollector, 5000) })
}

say('supervisor start')
await killOrphans()
await ensureCollector()
for (const w of WORKERS) startWorker(w)
for (const t of TUNNELS) startTunnel(t)
for (const e of EXTRA) startExtra(e)
startCloudflare()

setInterval(async () => {
  for (const w of WORKERS) {
    const k = kids.get(w.name)
    if (!k) { startWorker(w); continue }
    if (logAgeMs(k.log) > 6 * 60 * 1000) {
      say('worker ' + w.name + ' stale, restarting')
      try { k.child.kill() } catch {}
      setTimeout(() => {
        const cur = kids.get(w.name)
        if (cur && cur.child === k.child) startWorker(w)
      }, 5000)
    }
  }
  await ensureCollector()
  await ensureListeners()
}, 60000)
