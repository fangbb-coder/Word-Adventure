import { lazy, Suspense, useEffect, useState } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
// 路由级懒加载：首屏只加载登录/首页，其余页面按需分包，减小初始 JS 体积
const AdventurePage = lazy(() => import('./pages/AdventurePage'))
const AdminPage = lazy(() => import('./pages/AdminPage'))
const HomePage = lazy(() => import('./pages/HomePage'))
const LoginPage = lazy(() => import('./pages/LoginPage'))
const ParentPage = lazy(() => import('./pages/ParentPage'))
const PetPage = lazy(() => import('./pages/PetPage'))
const ResultPage = lazy(() => import('./pages/ResultPage'))
const SpellingPage = lazy(() => import('./pages/SpellingPage'))
const WordBookPage = lazy(() => import('./pages/WordBookPage'))
import { fetchSession } from './services/auth'
import { onNetworkReconnect } from './services/sync'
import { isParentPinSet } from './services/parentPin'
import { unlockAudio } from './services/speech'
import { clearStorageUser, recallLastUser, rememberLastUser, setStorageUser } from './services/storage'
import { DEFAULT_TEXTBOOK_ID } from './data/textbooks'
import { useGame } from './store/gameStore'
import { useTextbook } from './store/textbookStore'
import { useEffectiveOrientation } from './utils/orientation'
import { AccountBar } from './components/AccountBar'
import { OrientationToggle } from './components/Common'
import type { SessionUser } from './types'

type AuthState =
  | { status: 'checking' }
  | { status: 'anonymous'; offline: boolean }
  | { status: 'ready'; user: SessionUser; offline: boolean }

/** 懒加载页面时的占位，与启动页风格一致 */
function PageLoader() {
  return (
    <div className="grid min-h-screen place-items-center">
      <p className="text-sm font-bold text-[var(--color-ink-soft)]">加载中…</p>
    </div>
  )
}

export default function App() {
  // 把当前方向写到 <html data-orientation>，CSS 据此切换横屏布局
  const effectiveOrientation = useEffectiveOrientation()
  const [auth, setAuth] = useState<AuthState>({ status: 'checking' })
  const syncStatus = useGame((state) => state.syncStatus)
  const textbookId = useGame((state) => state.settings.textbookId)
  const selectTextbook = useTextbook((state) => state.selectTextbook)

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
      // 离线时只有本地数据可用，直接标记已同步，避免家长中心一直卡在「正在同步」
      useGame.setState({ syncStatus: 'offline', hydrated: true })
      guideNewUserToParent(user)
      return
    }
    void useGame.getState()
      .pullFromServer()
      .then(() => guideNewUserToParent(user))
  }


  /**
   * 新账号引导：刚创建、还没设过家长密码、也没有学习数据的账号，
   * 第一次登录直接带进家长中心 —— 先设密码，再在里面选教材。
   * 已有学习数据的老账号（含 lebao）不受影响，继续按原进度学习。
   */
  function guideNewUserToParent(user: SessionUser) {
    if (user.role === 'admin') return
    const state = useGame.getState()
    const hasProgress =
      Object.keys(state.wordProgress).length > 0 || Object.keys(state.levelClears).length > 0
    if (hasProgress) return
    // 已经设过密码：说明家长已经进过家长中心，不再打扰
    if (isParentPinSet(state.settings.pin, state.settings.parentPinSet)) return
    if (window.location.hash !== '#/parent') {
      window.location.hash = '#/parent'
    }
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

  // 教材词库始终跟随当前账号设置：首次登录、远端采纳新设置、导入或清零后都会触发。
  // 加载失败只回退实际词库，不改学习设置；首页仍保留“重试加载”入口。
  const authReady = auth.status === 'ready'
  const authUsername = authReady ? auth.user.username : ''
  const authAdmin = authReady && auth.user.role === 'admin'
  useEffect(() => {
    if (!authReady || authAdmin || !authUsername) return
    let active = true
    const wanted = textbookId ?? DEFAULT_TEXTBOOK_ID
    void (async () => {
      const result = await selectTextbook(wanted)
      if (result === 'error' && active) await selectTextbook(DEFAULT_TEXTBOOK_ID)
    })()
    return () => {
      active = false
    }
  }, [authAdmin, authReady, authUsername, selectTextbook, textbookId])

  // 回到前台时拉取服务器数据，实现换设备同步（仅在已登录时）
  useEffect(() => {
    if (auth.status !== 'ready' || auth.offline) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') void useGame.getState().pullFromServer()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [auth])

  // 网络从离线恢复时主动重试一次同步：离线失败的上传已出队，必须重新拉取后带出 dirty 数据
  useEffect(() => {
    if (auth.status !== 'ready' || auth.offline) return
    return onNetworkReconnect(() => void useGame.getState().pullFromServer())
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
            <Suspense fallback={<PageLoader />}>
              <LoginPage
                offline={auth.offline}
                onLoggedIn={(user) => {
                  // 登录后统一回到学习首页，避免停留在上一个账号的页面；超管直接进入账号管理
                  window.location.hash = user.role === 'admin' ? '#/admin' : '#/'
                  activate(user, false)
                }}
              />
            </Suspense>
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
            {/* 非首页的全局账号条：显示当前账号并提供退出入口 */}
            <AccountBar user={auth.user} />
            <Suspense fallback={<PageLoader />}>
              {auth.user.role === 'admin' ? (
                // 超管不参与学习，只保留账号管理页
                <Routes>
                  <Route path="/admin" element={<AdminPage user={auth.user} />} />
                  <Route path="*" element={<Navigate to="/admin" replace />} />
                </Routes>
              ) : (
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
              )}
            </Suspense>
          </HashRouter>
        </div>
      </div>
      {/* 全局横竖屏切换：覆盖所有页面，含未套 PageShell 的答题页 */}
      <OrientationToggle />
    </>
  )
}
