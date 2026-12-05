import { useNavigate } from 'react-router-dom'
import { EmptyState, PageShell, StarRow, TopBar } from '../components/Common'
import { isLevelUnlocked, orderedUnits } from '../utils/course'
import { useGame } from '../store/gameStore'
import { useTextbook } from '../store/textbookStore'

export default function AdventurePage() {
  const navigate = useNavigate()
  const game = useGame()
  const textbook = useTextbook((state) => state.textbook)
  const units = orderedUnits(game.settings.startUnit, textbook.units.length)

  return (
    <PageShell>
      <TopBar title="冒险地图" />
      <p className="mb-4 text-sm text-[var(--color-ink-soft)]">
        按 Unit {game.settings.startUnit} 开始轮换学习；每次 8 个单词（4 新 + 4 复习），本关全部学完即可通关。
      </p>

      {units.map((unit) => {
        const levels = textbook.levels.filter((level) => level.unit === unit)
        const unitInfo = textbook.units.find((item) => item.unit === unit)
        return (
          <section key={unit} className="mb-5">
            <h2 className="mb-2 px-1 text-sm font-extrabold text-[var(--color-primary-deep)]">
              {unitInfo?.name ?? `Unit ${unit}`}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {levels.map((level) => {
                const unlocked = isLevelUnlocked(level.id, game, textbook.levels, textbook.units.length)
                const clear = game.levelClears[String(level.id)]
                const count = textbook.words.filter((word) => word.levelId === level.id).length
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
                        {level.subtitle} · {count} 个词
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

      {textbook.levels.length === 0 && <EmptyState icon="🗺️" title="地图还在准备中" />}
    </PageShell>
  )
}
