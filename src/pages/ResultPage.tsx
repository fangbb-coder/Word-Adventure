import { useNavigate } from 'react-router-dom'
import { PageShell, StarRow } from '../components/Common'
import { useGame } from '../store/gameStore'
import { useTextbook } from '../store/textbookStore'
import { nextLevelAfter } from '../utils/course'

export default function ResultPage() {
  const navigate = useNavigate()
  const result = useGame((state) => state.lastResult)
  const coins = useGame((state) => state.coins)
  const streak = useGame((state) => state.streak)
  const startUnit = useGame((state) => state.settings.startUnit)
  const textbook = useTextbook((state) => state.textbook)
  const cleared = useGame((state) => Boolean(state.levelClears[String(result?.levelId ?? 0)]))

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

  const nextLevel = nextLevelAfter(result.levelId, startUnit, textbook.levels, textbook.units.length)
  const accuracy = result.total > 0 ? Math.round((result.correct / result.total) * 100) : 0

  return (
    <PageShell>
      <div className="card animate-pop mt-4 px-6 py-8 text-center">
        <p className="text-sm font-bold text-[var(--color-ink-soft)]">
          {cleared ? '关卡完成' : '本轮学习完成'}
        </p>
        <StarRow stars={result.stars} size="text-4xl" />
        <h1 className="mt-2 text-2xl font-extrabold">
          {!cleared
            ? '还差一点就通关！'
            : result.stars === 3
              ? '完美通关！'
              : result.stars === 2
                ? '表现不错！'
                : '坚持完成啦！'}
        </h1>
        <p className="mt-1 text-sm text-[var(--color-ink-soft)]">
          答对 {result.correct} / {result.total} · 正确率 {accuracy}%
        </p>
        {!cleared && (
          <p className="mt-2 rounded-xl bg-[#fff7e6] px-3 py-2 text-xs font-bold text-[#a4711b]">
            本关还有单词没学过，再练一组（8 个）就能通关。
          </p>
        )}

        <div className="mt-5 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-[#fff7e6] px-2 py-3">
            <p className="text-xl font-extrabold text-[#a4711b]">⭐ {result.coins}</p>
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

        {result.breakdown && (
          <p className="mt-2 text-[11px] text-[var(--color-ink-soft)]">
            基础 {result.breakdown.base}
            {result.breakdown.perfect > 0 && ` + 全对${result.breakdown.perfect}`}
            {result.breakdown.halved && ' · 重练减半'}
            {result.breakdown.doubled && ' · 今日首练双倍'}
            {result.breakdown.streakBonus > 0 && ` · 连续打卡+${result.breakdown.streakBonus}`}
            {result.breakdown.capped && ' · 已达今日上限'}
          </p>
        )}

        <p className="mt-4 text-xs text-[var(--color-ink-soft)]">
          当前金币余额 {coins}。去宠物页买食物喂小狐狸吧，答错的单词已进入错词本，记得复习。
        </p>
      </div>

      <div className="mt-5 space-y-3">
        {cleared && nextLevel && (
          <button
            type="button"
            onClick={() => navigate(`/play/${nextLevel.id}`, { replace: true })}
            className="btn-primary h-14 w-full text-base"
          >
            下一关：{nextLevel.title} →
          </button>
        )}
        {!cleared && (
          <button
            type="button"
            onClick={() => navigate(`/play/${result.levelId}`, { replace: true })}
            className="btn-primary h-14 w-full text-base"
          >
            继续本关 → 再学 8 个单词
          </button>
        )}
        {cleared && (
          <button
            type="button"
            onClick={() => navigate(`/play/${result.levelId}`, { replace: true })}
            className="btn-soft h-13 w-full"
          >
            🔁 再练一次
          </button>
        )}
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
