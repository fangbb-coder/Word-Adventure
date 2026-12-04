import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { logout } from '../services/auth'
import { clearStorageUser } from '../services/storage'
import { useGame } from '../store/gameStore'
import type { SessionUser } from '../types'

/** 退出当前账号：作废会话、清空内存数据后回到登录页（登录页会重新加载应用） */
export async function exitToLogin(): Promise<void> {
  await logout()
  clearStorageUser()
  useGame.getState().deactivateUser()
  window.location.hash = '#/'
  window.location.reload()
}

/**
 * 全局账号条：固定在右上角，显示当前账号并提供退出入口。
 * 首页头部本身已展示账号与退出按钮，这里不再重复渲染。
 */
export function AccountBar({ user }: { user: SessionUser }) {
  const location = useLocation()
  const [busy, setBusy] = useState(false)

  if (location.pathname === '/') return null

  return (
    // right-6：比默认右间距多退约一个汉字，避开右下角横竖屏切换按钮旋转后的遮挡
    <div className="fixed right-6 top-3 z-40 flex items-center gap-2 rounded-full border border-white/70 bg-white/90 px-3 py-1.5 shadow-md backdrop-blur">
      <span className="max-w-[7rem] truncate text-[11px] text-[var(--color-ink-soft)]">
        {user.username}
        {user.role === 'admin' && <span className="ml-1 font-bold text-[#a4711b]">超管</span>}
      </span>
      <button
        type="button"
        onClick={() => {
          setBusy(true)
          void exitToLogin()
        }}
        disabled={busy}
        className="btn-soft h-7 shrink-0 px-2.5 text-[11px]"
      >
        {busy ? '退出中…' : '退出登录'}
      </button>
    </div>
  )
}
