import { useEffect, useState } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import AdventurePage from './pages/AdventurePage'
import AdminPage from './pages/AdminPage'
import HomePage from './pages/HomePage'
import LoginPage from './pages/LoginPage'
import ParentPage from './pages/ParentPage'
import PetPage from './pages/PetPage'
import ResultPage from './pages/ResultPage'
import SpellingPage from './pages/SpellingPage'
import WordBookPage from './pages/WordBookPage'
import { fetchSession } from './services/auth'
import { unlockAudio } from './services/speech'
import { clearStorageUser, recallLastUser, rememberLastUser, setStorageUser } from './services/storage'
import { useGame } from './store/gameStore'
import { useEffectiveOrientation } from './utils/orientation'
import { OrientationToggle } from './components/Common'
import type { SessionUser } from './types'

type AuthState =
  | { status: 'checking' }
  | { status: 'anonymous'; offline: boolean }
  | { status: 'ready'; user: SessionUser; offline: boolean }

export default function App() {
  // 把当前方向写到 <html data-orientation>，CSS 据此切换横屏布局
  const effectiveOrientation = useEffectiveOrientation()
  const [auth, setAuth] = useState<AuthState>({ status: 'checking' })
  const syncStatus = useGame((state) => state.syncStatus)

  useEffect(() => {
    document.documentElement.dataset.orientation = effectiveOrientation
  }, [effectiveOrientation])

  /** 账号就绪：切换到该用户的本地数据，再拉取服务器数据 */
  function activate(user: SessionUser, offline: boolean) {
    setStorageUser(user.username)
    rememberLastUser(user)
    useGame.getState().activateUser()
    setAuth({ status: 'ready', user, offline })
    if (offline) {
      useGame.setState({ syncStatus: 'offline' })
      return
    }
    void useGame.getState().pullFromServer()
  }

  // 启动时先确认登录状态：已登录直接进入学习页，未登录显示登录页
  useEffect(() => {
    let active = true
    void fetchSession().then((result) => {
      if (!active) return
      if (result.status === 'online') {
        activate(result.user, false)
        return
      }
      if (result.status === 'offline') {
        // 服务器不可达时允许用上次登录的账号离线继续学习
        const last = recallLastUser()
        if (last) {
          activate(last, true)
          return
        }
        setAuth({ status: 'anonymous', offline: true })
        return
      }
      setAuth({ status: 'anonymous', offline: false })
    })
    return () => {
      active = false
    }
    // 只在启动时执行一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 会话过期时退回登录页，避免在未登录状态下继续写入
  useEffect(() => {
    if (syncStatus === 'unauthorized' && auth.status === 'ready') {
      clearStorageUser()
      useGame.getState().deactivateUser()
      setAuth({ status: 'anonymous', offline: false })
    }
  }, [syncStatus, auth.status])

  // 回到前台时拉取服务器数据，实现换设备同步（仅在已登录时）
  useEffect(() => {
    if (auth.status !== 'ready' || auth.offline) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') void useGame.getState().pullFromServer()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [auth])

  // 首次点击时解锁音频，保证进入关卡后首个单词能自动播报
  useEffect(() => {
    const onPointerDown = () => unlockAudio()
    window.addEventListener('pointerdown', onPointerDown, { once: true })
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [])

  if (auth.status === 'checking') {
    return (
      <>
        <div className="fake-viewport">
          <div className="app-rotate">
            <div className="grid min-h-screen place-items-center">
              <p className="text-sm font-bold text-[var(--color-ink-soft)]">Fox Words 加载中…</p>
            </div>
          </div>
        </div>
        <OrientationToggle />
      </>
    )
  }

  if (auth.status === 'anonymous') {
    return (
      <>
        <div className="fake-viewport">
          <div className="app-rotate">
            <LoginPage
              offline={auth.offline}
              onLoggedIn={(user) => {
                // 登录后统一回到学习首页，避免停留在上一个账号的页面
                window.location.hash = '#/'
                activate(user, false)
              }}
            />
          </div>
        </div>
        <OrientationToggle />
      </>
    )
  }

  return (
    <>
      {/* 伪横屏：外层 fake-viewport 负责滚动（不带 transform），内层 app-rotate 只负责旋转。
          微信/iOS 对 transform + fixed + overflow 的容器不响应触摸滚动，必须分层。 */}
      <div className="fake-viewport">
        <div className="app-rotate">
          <HashRouter>
            <Routes>
              <Route path="/" element={<HomePage user={auth.user} offline={auth.offline} />} />
              <Route path="/map" element={<AdventurePage />} />
              <Route path="/play/:levelId" element={<SpellingPage />} />
              <Route path="/result" element={<ResultPage />} />
              <Route path="/pet" element={<PetPage />} />
              <Route path="/words" element={<WordBookPage />} />
              <Route path="/parent" element={<ParentPage user={auth.user} />} />
              <Route path="/admin" element={<AdminPage user={auth.user} />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </HashRouter>
        </div>
      </div>
      {/* 全局横竖屏切换：覆盖所有页面，含未套 PageShell 的答题页 */}
      <OrientationToggle />
    </>
  )
}
