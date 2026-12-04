import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import KikoIcon from '../components/KikoIcon'
import { WORDS, LEVELS } from '../data/words'
import { getDecayedFullness, petLevelFromFeeds, xpInLevel, DAILY_POINTS_CAP } from '../services/reward'
import { logout } from '../services/auth'
import { clearStorageUser } from '../services/storage'
import { useGame } from '../store/gameStore'
import { nextLevelToPlay } from '../utils/course'
import { EntryButton, PageShell, ProgressBar } from '../components/Common'
import type { SessionUser } from '../types'

export default function HomePage({ user, offline }: { user: SessionUser; offline: boolean }) {
  const navigate = useNavigate()
  const game = useGame()
  const [loggingOut, setLoggingOut] = useState(false)
  const xp = xpInLevel(game.xp)
  const petFullness = getDecayedFullness(game.pet)
  const cleared = Object.keys(game.levelClears).length
  const nextLevel = nextLevelToPlay(game)
  const dueToday = WORDS.filter((word) => {
    const item = game.wordProgress[word.id]
    // 只统计已学过且到期的词，未学的不算复习
    if (!item) return false
    return !item.nextReviewAt || new Date(item.nextReviewAt).getTime() <= Date.now()
  }).length

  // 全新账号（无任何学习记录且未完成引导）：弹出起始单元选择
  const needsOnboarding =
    !game.settings.onboarded &&
    Object.keys(game.wordProgress).length === 0 &&
    Object.keys(game.levelClears).length === 0

  /** 退出当前账号：作废会话、清空内存数据后回到登录页 */
  async function handleLogout() {
    setLoggingOut(true)
    await logout()
    clearStorageUser()
    useGame.getState().deactivateUser()
    window.location.hash = '#/'
    window.location.reload()
  }

  return (
    <PageShell>
      <header className="mb-4 flex items-center justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--color-ink-soft)]">Fox Words</p>
          <h1 className="text-2xl font-extrabold">你好，{game.nickname}</h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="card px-3 py-1.5 text-sm font-bold">Lv.{game.level}</span>
          <span className="card px-3 py-1.5 text-sm font-bold">⭐ {game.coins}</span>
        </div>
      </header>

      {/* 竖屏保持原有纵向顺序；横屏由 CSS 把各块分配到左右两列，充分利用全宽 */}
      <div className="home-grid">
      <section className="home-xp card mb-4 px-5 py-4">
        <div className="mb-2 flex items-center justify-between text-xs font-bold text-[var(--color-ink-soft)]">
          <span>经验值</span>
          <span>
            {xp.current} / {xp.required}
          </span>
        </div>
        <ProgressBar percent={xp.percent} />
        <p className="mt-2 text-xs text-[var(--color-ink-soft)]">
          已通关 {cleared} / {LEVELS.length} 关 · 连续学习 {game.streak} 天 · 起始 Unit {game.settings.startUnit}
          {offline && ' · ⚠️ 离线模式'}
          {!offline && game.syncStatus === 'synced' && ' · ☁️ 已同步'}
          {!offline && game.syncStatus === 'syncing' && ' · ⟳ 同步中'}
          {!offline && game.syncStatus === 'offline' && ' · ⚠️ 离线'}
        </p>
      </section>

      <section className="home-pet card mb-4 flex items-center gap-4 px-5 py-4">
        <div className="grid h-16 w-16 place-items-center rounded-3xl bg-gradient-to-br from-[#ffe9cf] to-[#ffd3b0]">
          <KikoIcon className="h-14 w-14" animate={!game.settings.reduceMotion} />
        </div>
        <div className="flex-1">
          <p className="font-extrabold">{game.pet.name}</p>
          <p className="text-xs text-[var(--color-ink-soft)]">Lv.{petLevelFromFeeds(game.totalFeeds)} · 饱食度 {petFullness}%</p>
          <div className="mt-2">
            <ProgressBar percent={petFullness} tone="sun" />
          </div>
        </div>
        <EntryButton to="/pet" icon="🍎" label="喂养" />
      </section>

      <section className="home-daily card mb-5 px-5 py-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-[var(--color-ink-soft)]">每日任务</p>
            <p className="font-extrabold">
              {game.dailyTask.clearedLevels > 0 ? '今日已完成 ✅' : '完成 1 个关卡'}
            </p>
          </div>
          <span className="rounded-full bg-[#fff3d6] px-3 py-1 text-xs font-bold text-[#a4711b]">
            今日金币 {game.dailyTask.earnedPoints ?? 0}/{DAILY_POINTS_CAP}
          </span>
        </div>
        <p className="mt-2 text-xs text-[var(--color-ink-soft)]">
          今日到期复习 {dueToday} 个单词，先复习再学新词效果更好。
        </p>
      </section>

      <button
        type="button"
        onClick={() => navigate(`/play/${nextLevel.id}`)}
        className="home-start btn-primary mb-4 h-16 w-full text-lg"
      >
        ⚔️ 开始学习 · 第 {nextLevel.id} 关 · 8 词
      </button>

      <div className="home-entries mb-4 grid grid-cols-4 gap-3">
        <EntryButton to="/map" icon="🗺️" label="冒险地图" />
        <EntryButton to="/words" icon="📖" label="单词图鉴" />
        <EntryButton to="/pet" icon={<KikoIcon className="h-7 w-7" animate={false} />} label="我的宠物" />
        <EntryButton to="/parent" icon="👨‍👩‍👧" label="家长中心" />
      </div>

      {/* 所有用户都能看到的退出入口，避免只能藏在家长中心里 */}
      <div className="card mb-4 flex items-center justify-between gap-2 px-4 py-2">
        <p className="truncate text-xs text-[var(--color-ink-soft)]">
          当前账号 <span className="font-extrabold text-[var(--color-ink)]">{user.username}</span>
        </p>
        <button
          type="button"
          onClick={() => void handleLogout()}
          disabled={loggingOut}
          className="btn-soft h-9 shrink-0 px-3 text-xs"
        >
          {loggingOut ? '退出中…' : '退出登录'}
        </button>
      </div>

      {user.role === 'admin' && (
        <button
          type="button"
          onClick={() => navigate('/admin')}
          className="card mb-4 w-full px-5 py-3 text-left"
        >
          <p className="text-sm font-extrabold">👑 用户管理</p>
          <p className="text-xs text-[var(--color-ink-soft)]">可创建新的学习账号 →</p>
        </button>
      )}

      {game.wrongBook.length > 0 && (
        <button
          type="button"
          onClick={() => navigate('/words?filter=wrong')}
          className="home-wrong card w-full px-5 py-4 text-left"
        >
          <p className="text-sm font-extrabold">📕 错词本 · {game.wrongBook.length} 个</p>
          <p className="text-xs text-[var(--color-ink-soft)]">去复习这些还不熟的单词 →</p>
        </button>
      )}
      </div>

      {needsOnboarding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-6">
          <div className="w-full max-w-sm rounded-3xl bg-[var(--color-bg)] p-6 text-center shadow-2xl">
            <div className="text-4xl">🎉</div>
            <h2 className="mt-2 text-lg font-extrabold">欢迎来到单词王国！</h2>
            <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
              选一个起始单元开始冒险，之后可在家长中心随时调整。
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[1, 2, 3, 4, 5, 6].map((unit) => (
                <button
                  key={unit}
                  type="button"
                  onClick={() => game.updateSettings({ startUnit: unit, onboarded: true })}
                  className="h-14 rounded-2xl bg-white text-lg font-extrabold shadow-sm hover:bg-[#fff3d6]"
                >
                  U{unit}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => game.updateSettings({ onboarded: true })}
              className="mt-4 text-xs font-bold text-[var(--color-ink-soft)] underline"
            >
              跳过，从第 1 单元开始
            </button>
          </div>
        </div>
      )}
    </PageShell>
  )
}
