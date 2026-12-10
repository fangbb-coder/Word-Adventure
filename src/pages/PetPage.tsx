import { useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import KikoStage, { type FoxParticle } from '../components/KikoFox'
import { PageShell, ProgressBar, TopBar } from '../components/Common'
import { FOODS, getFood, type FoodDef } from '../data/foods'
import { sfx } from '../services/audio'
import {
  playPetAudio,
  preloadPetAudio,
  stopSpeaking,
} from '../services/speech'
import {
  FULLNESS_MAX,
  POINTS_PER_LEVEL,
  feedsInLevel,
  getDecayedFullness,
  levelFromXp,
  petLevelFromFeeds,
} from '../services/reward'
import { useGame } from '../store/gameStore'

/** 一条小狐狸台词：id 对应预生成音频文件名（public/assets/audio/pet/{id}.mp3） */
interface PetLine {
  id: string
  text: string
}

/** 已经吃饱时的台词 */
const FULL_LINES: PetLine[] = [
  { id: 'feed-full-1', text: '我吃饱了，谢谢！' },
  { id: 'feed-full-2', text: '肚子圆滚滚的，等会儿再喂我吧！' },
]
/** 已吃饱台词的音频 id，进入宠物页时预加载 */
const FULL_LINE_IDS: string[] = FULL_LINES.map((line) => line.id)
/** 吃饱时的飘出粒子 */
const FULL_PARTICLES = ['😋', '✨', '🍡', '💛']

/** 食物相关音频 id：台词 / 英文感叹词 / 英文单词，进入页面时一次性预加载 */
const FOOD_AUDIO_IDS: string[] = FOODS.flatMap((food) => [
  ...food.lines.map((_, index) => `food-${food.id}-${index + 1}`),
  `cheer-${food.id}`,
  `word-${food.id}`,
])

type Reaction = 'idle' | 'happy' | 'full' | 'deny'

function pickLine(pool: PetLine[]): PetLine {
  return pool[Math.floor(Math.random() * pool.length)]
}

/** 进度条百分比：饱食度直接取整，避免小数抖动 */
function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)))
}

export default function PetPage() {
  const game = useGame()
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [reaction, setReaction] = useState<Reaction>('idle')
  const [particles, setParticles] = useState<FoxParticle[]>([])
  const [speaking, setSpeaking] = useState(false)
  const [dragGhost, setDragGhost] = useState<{ foodId: string; x: number; y: number } | null>(null)

  const foxRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ foodId: string; startX: number; startY: number; moved: boolean } | null>(null)
  const timerRef = useRef<number | null>(null)

  const fullness = getDecayedFullness(game.pet)
  const feedInfo = feedsInLevel(game.totalFeeds)
  const petLevel = petLevelFromFeeds(game.totalFeeds)
  const playerLevel = levelFromXp(game.xp)
  const reduceMotion = game.settings.reduceMotion

  const ownedFoods = FOODS.map((food) => ({ food, count: game.inventory[food.id] ?? 0 })).filter(
    (item) => item.count > 0,
  )

  // 进入宠物页预加载所有宠物音频；离开时停止播放并清理计时器
  useEffect(() => {
    preloadPetAudio([...FULL_LINE_IDS, ...FOOD_AUDIO_IDS])
    return () => {
      stopSpeaking()
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  /** 在狐狸头顶飘出粒子，约 1.7 秒后消失 */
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

  /** 反应动作在若干毫秒后回到 idle */
  function flashReaction(next: Reaction, duration: number) {
    setReaction(next)
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setReaction('idle'), duration)
  }

  /** 说一句预生成音频台词（吃饱等），音频缺失回退 Web Speech */
  function sayPreloaded(line: PetLine) {
    setMessage(line.text)
    if (!game.settings.sound) return
    setSpeaking(true)
    void playPetAudio(line.id, line.text).finally(() => setSpeaking(false))
  }

  /** 播放食物台词：中文女童声 + 英文感叹词（预生成音频，缺失才回退 Web Speech） */
  function sayFoodLine(food: FoodDef) {
    const index = Math.floor(Math.random() * food.lines.length)
    const line = food.lines[index]
    setMessage(line)
    if (!game.settings.sound) return
    setSpeaking(true)
    void (async () => {
      try {
        await playPetAudio(`food-${food.id}-${index + 1}`, line)
        await playPetAudio(`cheer-${food.id}`, food.cheer)
      } finally {
        setSpeaking(false)
      }
    })()
  }

  function buyFood(food: FoodDef) {
    // 点击即朗读单词，买食物本身就是一次识词（预生成儿童声）
    if (game.settings.sound) {
      setSpeaking(true)
      void playPetAudio(`word-${food.id}`, food.word).finally(() => setSpeaking(false))
    }
    const outcome = game.buyFood(food.id)
    if (outcome === 'ok') {
      if (game.settings.sound) sfx.tap()
      setNotice(`买到了 ${food.emoji} ${food.name}，去喂小狐狸吧！`)
      return
    }
    if (outcome === 'no-points') {
      const shortfall = food.price - game.coins
      const levelsNeeded = Math.max(1, Math.ceil(shortfall / POINTS_PER_LEVEL))
      setNotice(`金币不够啦，再练 ${levelsNeeded} 关就能买到 ${food.word} 了。`)
    }
  }

  function feedFood(foodId: string) {
    const food = getFood(foodId)
    if (!food) return
    const outcome = game.feedPet(foodId)
    if (outcome === 'ok') {
      if (game.settings.sound) sfx.feed()
      sayFoodLine(food)
      setNotice('')
      flashReaction('happy', 1500)
      spawnParticles([food.emoji, '❤️', '✨', '💕'], 10)
      return
    }
    if (outcome === 'full') {
      sayPreloaded(pickLine(FULL_LINES))
      flashReaction('full', 1500)
      spawnParticles(FULL_PARTICLES, 7)
      return
    }
    setNotice('这个食物吃完啦，去商店再买一个吧。')
  }

  function handlePointerDown(foodId: string, event: ReactPointerEvent<HTMLButtonElement>) {
    if ((game.inventory[foodId] ?? 0) <= 0) return
    dragRef.current = { foodId, startX: event.clientX, startY: event.clientY, moved: false }
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId)
    } catch {
      // 合成事件或部分浏览器不支持指针捕获，不影响点击喂养
    }
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current
    if (!drag) return
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 8) {
      drag.moved = true
    }
    if (drag.moved) setDragGhost({ foodId: drag.foodId, x: event.clientX, y: event.clientY })
  }

  /** 结束一次拖拽：判断落点是否在小狐狸跟前并投喂 */
  function finishDrag(clientX: number, clientY: number) {
    const drag = dragRef.current
    dragRef.current = null
    setDragGhost(null)
    if (!drag) return
    // 未发生明显位移视为点击喂养
    if (!drag.moved) {
      feedFood(drag.foodId)
      return
    }
    // 拖到小狐狸跟前（含一小圈容差）即投喂
    const rect = foxRef.current?.getBoundingClientRect()
    const pad = 24
    if (
      rect &&
      clientX >= rect.left - pad &&
      clientX <= rect.right + pad &&
      clientY >= rect.top - pad &&
      clientY <= rect.bottom + pad
    ) {
      feedFood(drag.foodId)
    }
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    finishDrag(event.clientX, event.clientY)
  }

  function handlePointerCancel() {
    dragRef.current = null
    setDragGhost(null)
  }

  // 兜底：部分 WebView 指针捕获失效时，松手落在按钮外也能结束拖拽并投喂
  useEffect(() => {
    function onWindowUp(event: PointerEvent) {
      finishDrag(event.clientX, event.clientY)
    }
    function onWindowCancel() {
      dragRef.current = null
      setDragGhost(null)
    }
    window.addEventListener('pointerup', onWindowUp)
    window.addEventListener('pointercancel', onWindowCancel)
    return () => {
      window.removeEventListener('pointerup', onWindowUp)
      window.removeEventListener('pointercancel', onWindowCancel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game])

  const ghostFood = dragGhost ? getFood(dragGhost.foodId) : null

  return (
    <PageShell>
      <TopBar title="我的宠物" />

      {/* 横屏：左上小狐狸，右上我的食物 + 商店，下方成长记录，整屏对齐无空白 */}
      <div className="pet-grid">
      <section className="pet-stage card mb-4 px-6 py-6 text-center">
        <div ref={foxRef} className="flex justify-center">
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
          宠物等级 Lv.{petLevel} · 累计喂养 {game.totalFeeds} 次 · 玩家等级 Lv.{playerLevel}
        </p>

        <div className="mt-5 space-y-3 text-left">
          <div>
            <div className="mb-1 flex justify-between text-xs font-bold text-[var(--color-ink-soft)]">
              <span>饱食度</span>
              <span>
                {clampPercent(fullness)}% / {FULLNESS_MAX}%
              </span>
            </div>
            <ProgressBar percent={clampPercent(fullness)} tone="sun" />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-xs font-bold text-[var(--color-ink-soft)]">
              <span>升到下一级还差</span>
              <span>
                {feedInfo.required - feedInfo.current} 次喂养
              </span>
            </div>
            <ProgressBar percent={feedInfo.percent} tone="mint" />
          </div>
        </div>
      </section>

      <div className="pet-side">
      <section className="card mb-4 px-5 py-5">
        <p className="text-sm font-extrabold">🍽 我的食物</p>
        <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
          点一下食物喂给小狐狸，或者把食物拖到它身上。
        </p>

        {ownedFoods.length === 0 ? (
          <p className="mt-3 rounded-xl bg-white/70 px-3 py-3 text-center text-xs text-[var(--color-ink-soft)]">
            还没有食物，先去下面的商店买一个吧。
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {ownedFoods.map(({ food, count }) => (
              <button
                key={food.id}
                type="button"
                onPointerDown={(event) => handlePointerDown(food.id, event)}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                onClick={(event) => {
                  // 避免 pointerup 与 click 重复喂食；键盘触发的 click detail 为 0。
                  if (event.detail === 0) feedFood(food.id)
                }}
                className="flex touch-none select-none items-center gap-1 rounded-2xl border border-[var(--color-primary)]/25 bg-white/85 px-3 py-2 text-sm font-bold shadow-sm transition active:scale-95"
                aria-label={`喂 ${food.name}`}
              >
                <span className="text-xl" aria-hidden="true">
                  {food.emoji}
                </span>
                <span>{food.name}</span>
                <span className="text-xs text-[var(--color-ink-soft)]">×{count}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="card mb-4 px-5 py-5">
        <div className="flex items-center justify-between">
          <p className="text-sm font-extrabold">🛒 食物商店</p>
          <span className="rounded-full bg-[#fff3d6] px-3 py-1 text-xs font-bold text-[#a4711b]">
            ⭐ {game.coins} 金币
          </span>
        </div>
        <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
          点一下买下食物，顺便听听它的英文名字；点错也没关系，不会扣分。
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2">
          {FOODS.map((food) => {
            const affordable = game.coins >= food.price
            const levelsNeeded = Math.max(
              1,
              Math.ceil((food.price - game.coins) / POINTS_PER_LEVEL),
            )
            return (
              <button
                key={food.id}
                type="button"
                onClick={() => buyFood(food)}
                className={`flex items-center gap-2 rounded-2xl border px-3 py-2 text-left transition active:scale-[0.98] ${
                  affordable
                    ? 'border-[var(--color-primary)]/25 bg-white/80'
                    : 'border-transparent bg-white/45'
                }`}
              >
                <span className="text-2xl" aria-hidden="true">
                  {food.emoji}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-extrabold">{food.word}</span>
                  <span className="block text-[11px] text-[var(--color-ink-soft)]">{food.name}</span>
                  <span className="block text-[11px] font-bold text-[#a4711b]">⭐ {food.price}</span>
                </span>
                {!affordable && (
                  <span className="rounded-full bg-[#fff3d6] px-2 py-0.5 text-[10px] font-bold text-[#a4711b]">
                    再练 {levelsNeeded} 关
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {notice && (
          <p className="mt-3 rounded-xl bg-[#fff7e6] px-3 py-2 text-xs font-bold text-[#a4711b]">
            {notice}
          </p>
        )}
      </section>
      </div>

      <section className="pet-growth card px-5 py-4">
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
      </div>

      {dragGhost &&
        ghostFood &&
        createPortal(
          // 挂到 body：伪横屏是内部容器旋转 90°，挂在旋转容器里会让拖拽物位置错乱、看起来从下方冒出
          <div
            className="pointer-events-none fixed z-[60] -translate-x-1/2 -translate-y-1/2 text-4xl drop-shadow-lg"
            style={{ left: dragGhost.x, top: dragGhost.y }}
            aria-hidden="true"
          >
            {ghostFood.emoji}
          </div>,
          document.body,
        )}
    </PageShell>
  )
}
