import { useEffect, useState } from 'react'
import KikoStage, { type FoxParticle } from '../components/KikoFox'
import { PageShell, ProgressBar, TopBar } from '../components/Common'
import { sfx } from '../services/audio'
import { playPetAudio, preloadPetAudio, stopSpeaking } from '../services/speech'
import {
  getDecayedFullness,
  levelFromXp,
  petLevelFromXp,
  petXpInLevel,
  xpInLevel,
} from '../services/reward'
import { useGame } from '../store/gameStore'

/** 一条小狐狸台词：id 对应预生成音频文件名（public/assets/audio/pet/{id}.mp3） */
interface PetLine {
  id: string
  text: string
}

/** 喂食成功时的台词（随机一条，配合蹦跳动作） */
const FEED_LINES: PetLine[] = [
  { id: 'feed-ok-1', text: '谢谢你的食物，真好吃呀！' },
  { id: 'feed-ok-2', text: 'Yummy！' },
  { id: 'feed-ok-3', text: '太好吃了！' },
  { id: 'feed-ok-4', text: '谢谢投喂，真香！' },
  { id: 'feed-ok-5', text: '这是我今天最开心的事！' },
]
/** 已经吃饱时的台词 */
const FULL_LINES: PetLine[] = [
  { id: 'feed-full-1', text: '我吃饱了，谢谢！' },
  { id: 'feed-full-2', text: '肚子圆滚滚的，等会儿再喂我吧！' },
]
/** 金币不足时的台词 */
const NO_COINS_LINE: PetLine = {
  id: 'feed-no-coins',
  text: '金币不够啦，去完成关卡赚金币吧。',
}
/** 所有台词 id，进入宠物页时一次性预加载，避免首次播放卡顿 */
const ALL_PET_LINE_IDS: string[] = [...FEED_LINES, ...FULL_LINES, NO_COINS_LINE].map(
  (line) => line.id,
)
/** 不同反应时飘出的粒子 */
const FEED_PARTICLES = ['❤️', '✨', '🍎', '🍖', '💕', '🐟']
const FULL_PARTICLES = ['😋', '✨', '🍡', '💛']
const DENY_PARTICLES = ['💧', '🪙', '💦']

type Reaction = 'idle' | 'happy' | 'full' | 'deny'

function pickLine(pool: PetLine[]): PetLine {
  return pool[Math.floor(Math.random() * pool.length)]
}

export default function PetPage() {
  const game = useGame()
  const [message, setMessage] = useState('')
  const [reaction, setReaction] = useState<Reaction>('idle')
  const [particles, setParticles] = useState<FoxParticle[]>([])
  const [speaking, setSpeaking] = useState(false)
  const petXpInfo = petXpInLevel(game.pet.xp)
  const playerXp = xpInLevel(game.xp)
  const fullness = getDecayedFullness(game.pet)
  const reduceMotion = game.settings.reduceMotion

  // 进入宠物页预加载台词音频；离开时停止正在播放的语音
  useEffect(() => {
    preloadPetAudio(ALL_PET_LINE_IDS)
    return () => stopSpeaking()
  }, [])

  /** 在狐狸头顶飘出粒子（爱心 / 美食 / 金币），约 1.7 秒后消失 */
  function spawnParticles(symbols: string[], count: number) {
    if (reduceMotion) return
    const base = Date.now()
    const next: FoxParticle[] = Array.from({ length: count }, (_, index) => ({
      id: base + index,
      emoji: symbols[Math.floor(Math.random() * symbols.length)],
      offsetX: Math.round((Math.random() - 0.5) * 150),
      driftX: Math.round((Math.random() - 0.5) * 90),
      rot: Math.round((Math.random() - 0.5) * 36),
      delay: index * 0.08,
    }))
    setParticles(next)
    window.setTimeout(() => setParticles([]), 1700)
  }

  /** 显示台词并播放预生成女童声音频；音频不可用时回退 Web Speech */
  function say(line: PetLine) {
    setMessage(line.text)
    if (game.settings.sound) {
      setSpeaking(true)
      void playPetAudio(line.id, line.text).finally(() => setSpeaking(false))
    }
  }

  function feed() {
    const outcome = game.feedPet()
    if (outcome === 'ok') {
      const line = pickLine(FEED_LINES)
      if (game.settings.sound) sfx.feed()
      say(line)
      setReaction('happy')
      spawnParticles(FEED_PARTICLES, 10)
      window.setTimeout(() => setReaction('idle'), 1500)
    } else if (outcome === 'no-coins') {
      say(NO_COINS_LINE)
      setReaction('deny')
      spawnParticles(DENY_PARTICLES, 5)
      window.setTimeout(() => setReaction('idle'), 1000)
    } else {
      say(pickLine(FULL_LINES))
      setReaction('full')
      spawnParticles(FULL_PARTICLES, 7)
      window.setTimeout(() => setReaction('idle'), 1500)
    }
  }

  return (
    <PageShell>
      <TopBar title="我的宠物" />

      <section className="card mb-4 px-6 py-8 text-center">
        <div className="mb-3">
          <KikoStage
            reaction={reaction}
            message={message}
            name={game.pet.name}
            speaking={speaking}
            reduceMotion={reduceMotion}
            particles={particles}
          />
        </div>
        <h1 className="text-2xl font-extrabold">{game.pet.name}</h1>
        <p className="text-sm text-[var(--color-ink-soft)]">
          宠物等级 Lv.{petLevelFromXp(game.pet.xp)} · 玩家等级 Lv.{levelFromXp(game.xp)}
        </p>

        <div className="mt-5 space-y-3 text-left">
          <div>
            <div className="mb-1 flex justify-between text-xs font-bold text-[var(--color-ink-soft)]">
              <span>饱食度</span>
              <span>{fullness}%</span>
            </div>
            <ProgressBar percent={fullness} tone="sun" />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-xs font-bold text-[var(--color-ink-soft)]">
              <span>宠物经验</span>
              <span>
                {petXpInfo.current} / {petXpInfo.required}
              </span>
            </div>
            <ProgressBar percent={petXpInfo.percent} tone="mint" />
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
          每次花费 10 金币，恢复 25 饱食度并获得 5 点宠物经验。饱食度每天会下降，记得常来喂；答题只升玩家等级，宠物经验只能靠喂食获得。完成关卡和复习错词都能赚金币。
        </p>
        <button type="button" onClick={feed} className="btn-primary mt-3 h-13 w-full">
          喂小狐狸 · 🪙 10
        </button>
        <p className="mt-3 text-center text-xs text-[var(--color-ink-soft)]">
          当前金币：🪙 {game.coins}
        </p>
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
