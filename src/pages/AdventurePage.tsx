import { useNavigate } from 'react-router-dom'
import { EmptyState, PageShell, StarRow, TopBar } from '../components/Common'
import { LEVELS, UNIT_TITLES, wordsOfLevel } from '../data/words'
import { isLevelUnlocked, orderedUnits } from '../utils/course'
import { useGame } from '../store/gameStore'

export default function AdventurePage() {
  const navigate = useNavigate()
  const game = useGame()
  const units = orderedUnits(game.settings.startUnit)

  return (
    <PageShell>
      <TopBar title="冒险地图" />
      <p className="mb-4 text-sm text-[var(--color-ink-soft)]">
        按 Unit {game.settings.startUnit} 开始轮换学习；每次 8 个单词（5 新 + 3 复习），本关全部学完即可通关。
      </p>

      {units.map((unit) => {
        const levels = LEVELS.filter((level) => level.unit === unit)
        return (
          <section key={unit} className="mb-5">
            <h2 className="mb-2 px-1 text-sm font-extrabold text-[var(--color-primary-deep)]">
              {UNIT_TITLES[unit]}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {levels.map((level) => {
                const unlocked = isLevelUnlocked(level.id, game)
                const clear = game.levelClears[String(level.id)]
                const words = wordsOfLevel(level.id)
                return (
                  <button
                    key={level.id}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => navigate(`/play/${level.id}`)}
                    className={`card flex w-full items-center gap-3 px-4 py-3 text-left transition ${
                      unlocked ? 'hover:-translate-y-0.5' : 'opacity-55'
                    }`}
                  >
                    <span
                      className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-lg font-extrabold ${
                        clear
                          ? 'bg-[#e6fbf1] text-[#1d9c6d]'
                          : unlocked
                            ? 'bg-[#eef1ff] text-[var(--color-primary-deep)]'
                            : 'bg-white/60 text-[var(--color-ink-soft)]'
                      }`}
                    >
                      {unlocked ? level.id : '🔒'}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-extrabold">{level.title}</span>
                      <span className="block truncate text-xs text-[var(--color-ink-soft)]">
                        {level.subtitle} · {words.length} 个词
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <StarRow stars={clear?.stars ?? 0} />
                      <span className="block text-[11px] text-[var(--color-ink-soft)]">
                        {clear ? '已通关' : unlocked ? '可挑战' : '未解锁'}
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}

      {LEVELS.length === 0 && <EmptyState icon="🗺️" title="地图还在准备中" />}
    </PageShell>
  )
}
