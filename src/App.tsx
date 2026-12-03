import { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import AdventurePage from './pages/AdventurePage'
import HomePage from './pages/HomePage'
import ParentPage from './pages/ParentPage'
import PetPage from './pages/PetPage'
import ResultPage from './pages/ResultPage'
import SpellingPage from './pages/SpellingPage'
import WordBookPage from './pages/WordBookPage'
import { unlockAudio } from './services/speech'
import { useGame } from './store/gameStore'
import { useEffectiveOrientation } from './utils/orientation'
import { OrientationToggle } from './components/Common'

export default function App() {
  // 把当前方向写到 <html data-orientation>，CSS 据此切换横屏布局
  const effectiveOrientation = useEffectiveOrientation()
  useEffect(() => {
    document.documentElement.dataset.orientation = effectiveOrientation
  }, [effectiveOrientation])

  // 启动与回到前台时拉取服务器数据，实现换设备同步
  useEffect(() => {
    void useGame.getState().pullFromServer()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void useGame.getState().pullFromServer()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  // 首次点击时解锁音频，保证进入关卡后首个单词能自动播报
  useEffect(() => {
    const onPointerDown = () => unlockAudio()
    window.addEventListener('pointerdown', onPointerDown, { once: true })
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [])

  return (
    <>
      {/* 伪横屏：外层 fake-viewport 负责滚动（不带 transform），内层 app-rotate 只负责旋转。
          微信/iOS 对 transform + fixed + overflow 的容器不响应触摸滚动，必须分层。 */}
      <div className="fake-viewport">
        <div className="app-rotate">
          <HashRouter>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/map" element={<AdventurePage />} />
              <Route path="/play/:levelId" element={<SpellingPage />} />
              <Route path="/result" element={<ResultPage />} />
              <Route path="/pet" element={<PetPage />} />
              <Route path="/words" element={<WordBookPage />} />
              <Route path="/parent" element={<ParentPage />} />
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
