import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { exitToLogin } from '../services/exit'
import type { SessionUser } from '../types'

/**
 * 全局账号条：固定在右上角，显示当前账号并提供退出入口。
 * 首页头部本身已展示账号与退出按钮，这里不再重复渲染。
 */
export function AccountBar({ user }: { user: SessionUser }) {
  const location = useLocation()
  const [busy, setBusy] = useState(false)

  if (location.pathname === '/') return null

  return (
    // 竖屏靠右避开题号；横屏由 .account-bar 样式再左移到 right: 7rem，避开横竖屏切换按钮
    <div className="account-bar fixed right-10 top-3 z-40 flex items-center gap-2 rounded-full border border-white/70 bg-white/90 px-3 py-1.5 shadow-md backdrop-blur">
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
