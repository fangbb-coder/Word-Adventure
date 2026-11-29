import { useNavigate } from 'react-router-dom'
import { PageShell, StarRow } from '../components/Common'
import { useGame } from '../store/gameStore'
import { nextLevelAfter } from '../utils/course'

export default function ResultPage() {
  const navigate = useNavigate()
  const result = useGame((state) => state.lastResult)
  const coins = useGame((state) => state.coins)
  const streak = useGame((state) => state.streak)
  const startUnit = useGame((state) => state.settings.startUnit)

  if (!result) {
    return (
      <PageShell>
        <div className="card px-6 py-10 text-center">
          <p className="text-lg font-bold">还没有关卡成绩</p>
          <button type="button" onClick={() => navigate('/map')} className="btn-primary mt-4 h-12 w-full">
            去冒险地图
          </button>
        </div>
      </PageShell>
    )
  }

  const nextLevel = nextLevelAfter(result.levelId, startUnit)
  const accuracy = result.total > 0 ? Math.round((result.correct / result.total) * 100) : 0

  return (
    <PageShell>
      <div className="card animate-pop mt-4 px-6 py-8 text-center">
        <p className="text-sm font-bold text-[var(--color-ink-soft)]">关卡完成</p>
        <StarRow stars={result.stars} size="text-4xl" />
        <h1 className="mt-2 text-2xl font-extrabold">
          {result.stars === 3 ? '完美通关！' : result.stars === 2 ? '表现不错！' : '坚持完成啦！'}
        </h1>
        <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
          答对 {result.correct} / {result.total} · 正确率 {accuracy}%
        </p>

        <div className="mt-5 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-[#fff7e6] px-2 py-3">
            <p className="text-xl font-extrabold text-[#a4711b]">🪙 {result.coins}</p>
            <p className="text-[11px] font-bold text-[#a4711b]">金币</p>
          </div>
          <div className="rounded-2xl bg-[#eef1ff] px-2 py-3">
            <p className="text-xl font-extrabold text-[var(--color-primary-deep)]">✨ {result.xp}</p>
            <p className="text-[11px] font-bold text-[var(--color-primary-deep)]">经验</p>
          </div>
          <div className="rounded-2xl bg-[#e6fbf1] px-2 py-3">
            <p className="text-xl font-extrabold text-[#1d9c6d]">🔥 {streak}</p>
            <p className="text-[11px] font-bold text-[#1d9c6d]">连续天数</p>
          </div>
        </div>

        <p className="mt-4 text-xs text-[var(--color-ink-soft)]">
          当前金币余额 {coins}。答错的单词已进入错词本，记得复习。
        </p>
      </div>

      <div className="mt-5 space-y-3">
        {nextLevel && (
          <button
            type="button"
            onClick={() => navigate(`/play/${nextLevel.id}`, { replace: true })}
            className="btn-primary h-14 w-full text-base"
          >
            下一关：{nextLevel.title} →
          </button>
        )}
        <button
          type="button"
          onClick={() => navigate(`/play/${result.levelId}`, { replace: true })}
          className="btn-soft h-13 w-full"
        >
          🔁 再练一次
        </button>
        <div className="flex gap-3">
          <button type="button" onClick={() => navigate('/map')} className="btn-soft h-13 flex-1">
            冒险地图
          </button>
          <button type="button" onClick={() => navigate('/')} className="btn-soft h-13 flex-1">
            回到首页
          </button>
        </div>
      </div>
    </PageShell>
  )
}
