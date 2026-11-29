import { useState } from 'react'
import { PageShell, ProgressBar, TopBar } from '../components/Common'
import { sfx } from '../services/audio'
import { levelFromXp, xpInLevel } from '../services/reward'
import { useGame } from '../store/gameStore'

const PET_LEVEL_XP = 50

export default function PetPage() {
  const game = useGame()
  const [message, setMessage] = useState('')
  const petXp = game.pet.xp % PET_LEVEL_XP
  const playerXp = xpInLevel(game.xp)

  function feed() {
    const outcome = game.feedPet()
    if (outcome === 'ok') {
      if (game.settings.sound) sfx.feed()
      setMessage('小狐狸吃得津津有味！')
    } else if (outcome === 'no-coins') {
      setMessage('金币不够啦，去完成关卡赚金币吧。')
    } else {
      setMessage('小狐狸已经吃饱了，等会儿再喂吧。')
    }
  }

  return (
    <PageShell>
      <TopBar title="我的宠物" />

      <section className="card mb-4 px-6 py-8 text-center">
        <div className="mx-auto mb-3 grid h-40 w-40 place-items-center rounded-full bg-gradient-to-br from-[#ffe9cf] to-[#ffd3b0] text-[120px] leading-none shadow-inner">
          🦊
        </div>
        <h1 className="text-2xl font-extrabold">{game.pet.name}</h1>
        <p className="text-sm text-[var(--color-ink-soft)]">
          宠物等级 Lv.{game.pet.level} · 玩家等级 Lv.{levelFromXp(game.xp)}
        </p>

        <div className="mt-5 space-y-3 text-left">
          <div>
            <div className="mb-1 flex justify-between text-xs font-bold text-[var(--color-ink-soft)]">
              <span>饱食度</span>
              <span>{game.pet.fullness}%</span>
            </div>
            <ProgressBar percent={game.pet.fullness} tone="sun" />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-xs font-bold text-[var(--color-ink-soft)]">
              <span>宠物经验</span>
              <span>
                {petXp} / {PET_LEVEL_XP}
              </span>
            </div>
            <ProgressBar percent={(petXp / PET_LEVEL_XP) * 100} tone="mint" />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-xs font-bold text-[var(--color-ink-soft)]">
              <span>玩家经验</span>
              <span>
                {playerXp.current} / {playerXp.required}
              </span>
            </div>
            <ProgressBar percent={playerXp.percent} />
          </div>
        </div>
      </section>

      <section className="card mb-4 px-5 py-5">
        <p className="text-sm font-extrabold">🍎 喂食</p>
        <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
          每次花费 10 金币，恢复 25 饱食度并获得 5 点宠物经验。完成关卡和复习错词都能赚金币。
        </p>
        <button type="button" onClick={feed} className="btn-primary mt-3 h-13 w-full">
          喂小狐狸 · 🪙 10
        </button>
        {message && <p className="mt-2 text-center text-xs font-bold text-[var(--color-primary-deep)]">{message}</p>}
        <p className="mt-3 text-center text-xs text-[var(--color-ink-soft)]">当前金币：🪙 {game.coins}</p>
      </section>

      <section className="card px-5 py-4">
        <p className="text-sm font-extrabold">成长记录</p>
        <div className="mt-2 grid grid-cols-2 gap-2 text-center text-sm">
          <div className="rounded-2xl bg-white/70 px-2 py-3">
            <p className="text-lg font-extrabold">{Object.keys(game.wordProgress).length}</p>
            <p className="text-[11px] text-[var(--color-ink-soft)]">学过的单词</p>
          </div>
          <div className="rounded-2xl bg-white/70 px-2 py-3">
            <p className="text-lg font-extrabold">{Object.keys(game.levelClears).length}</p>
            <p className="text-[11px] text-[var(--color-ink-soft)]">通关关卡</p>
          </div>
        </div>
      </section>
    </PageShell>
  )
}
