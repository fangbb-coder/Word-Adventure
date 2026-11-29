import { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import AdventurePage from './pages/AdventurePage'
import HomePage from './pages/HomePage'
import ParentPage from './pages/ParentPage'
import PetPage from './pages/PetPage'
import ResultPage from './pages/ResultPage'
import SpellingPage from './pages/SpellingPage'
import WordBookPage from './pages/WordBookPage'
import { useGame } from './store/gameStore'

export default function App() {
  // 启动与回到前台时拉取服务器数据，实现换设备同步
  useEffect(() => {
    void useGame.getState().pullFromServer()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void useGame.getState().pullFromServer()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  return (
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
  )
}
