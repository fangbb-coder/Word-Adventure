// 原子认领：多通道 worker（7 个 pollinations 池 + AI Horde + agnes）共享同一份剩余队列时，
// 用「独占创建文件」保证同一个词不会被两个 worker 同时生成。
// 之所以不用哈希分片：尾段剩余词的哈希分布极不均（实测 166 张里有 59 张挤在同一个分片，
// 两个分片为空），分片模式下空池会空转、重池会拖尾。
// 认领文件放在 data/.claims，不进 public，避免被静态站或 QC 脚本扫到。
import { mkdirSync, openSync, writeSync, closeSync, unlinkSync, statSync } from 'node:fs'
import { join } from 'node:path'

// 兜底 TTL：worker 崩溃/被重启时留下的认领，8 分钟后自动失效。
// TTL 必须远大于单张生成耗时（约 30 秒），但也不能太长 ——
// 否则守护重启一次就会有一批词被“隐形认领”卡住十几分钟。
const TTL_MS = 8 * 60 * 1000
let dir = 'data/.claims'

export function initClaims(dirPath) {
  dir = dirPath || dir
  try { mkdirSync(dir, { recursive: true }) } catch {}
  return dir
}

export function claimPath(key) {
  return join(dir, key)
}

export function claimKey(key) {
  const p = claimPath(key)
  try {
    const fd = openSync(p, 'wx')
    writeSync(fd, String(process.pid))
    closeSync(fd)
    return true
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
    // 认领已过期（持有者崩溃）就抢过来
    try {
      const st = statSync(p)
      if (Date.now() - st.mtimeMs > TTL_MS) {
        try { unlinkSync(p) } catch {}
        return claimKey(key)
      }
    } catch {}
    return false
  }
}

export function releaseKey(key) {
  try { unlinkSync(claimPath(key)) } catch {}
}
