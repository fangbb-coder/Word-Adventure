import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { sfx } from '../services/audio'
import { speakWord, stopSpeaking } from '../services/speech'
import { useGame } from '../store/gameStore'
import type { WordEntry } from '../types'
import {
  buildLetterTiles,
  composeAnswer,
  isAnswerCorrect,
  isLetterChar,
  lettersOf,
  slotLayout,
} from '../utils/spelling'
import { PageShell, WordArt } from './Common'
import SyllableWord from './SyllableWord'

interface DragSpellRoundProps {
  words: WordEntry[]
  title: string
  subtitle?: string
  onDone: () => void
  onExit: () => void
}

interface DragTile {
  id: string
  char: string
}

/** 连续拼错达到该次数即判定为没掌握：记一次错题并自动进入下一个单词 */
const MAX_ATTEMPTS = 3

/**
 * 学习环节的拖拽拼写练习：把字母块拖到槽位里组成单词。
 * 触摸端按住拖动，鼠标端按住拖动；轻点字母块会填进第一个空槽。
 * 拼错先清空重来，连续失败 3 次或点「不会」时记入错题并自动跳过。
 */
export default function DragSpellRound({
  words,
  title,
  subtitle,
  onDone,
  onExit,
}: DragSpellRoundProps) {
  const game = useGame()
  const [index, setIndex] = useState(0)
  const [status, setStatus] = useState<'answering' | 'correct' | 'wrong'>('answering')
  const [attempts, setAttempts] = useState(0)
  const [slots, setSlots] = useState<(string | null)[]>([])
  const [dragTileId, setDragTileId] = useState<string | null>(null)
  const [speaking, setSpeaking] = useState(false)
  const [ttsError, setTtsError] = useState(false)
  const [showAnswer, setShowAnswer] = useState(false)

  const word = words[index]
  const chars = useMemo(() => (word ? lettersOf(word.word) : []), [word])
  const fillableCount = useMemo(() => chars.filter(isLetterChar).length, [chars])
  const layout = useMemo(() => (word ? slotLayout(word.word) : []), [word])

  // 字母池：答案字母 + 2 个干扰字母，打乱顺序；换词或拼错重来时重新生成
  const tiles = useMemo<DragTile[]>(
    () => (word ? buildLetterTiles(word.word, 2).map((tile) => ({ id: tile.id, char: tile.char })) : []),
    // 重试轮次参与依赖：拼错后换一批打乱顺序，避免靠位置记忆
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [word?.id, attempts],
  )
  const tileById = useMemo(() => new Map(tiles.map((tile) => [tile.id, tile])), [tiles])

  const dragRef = useRef<{ tileId: string; pointerId: number; startX: number; startY: number } | null>(null)
  const suppressClick = useRef(false)
  const nextTimer = useRef<number | null>(null)

  // 换词：清空槽位与状态
  useEffect(() => {
    setSlots(Array.from({ length: fillableCount }, () => null))
    setStatus('answering')
    setAttempts(0)
    setDragTileId(null)
    setShowAnswer(false)
    setTtsError(false)
    setSpeaking(false)
    return () => {
      if (nextTimer.current) window.clearTimeout(nextTimer.current)
      stopSpeaking()
    }
  }, [index, fillableCount, word?.id])

  /** 播放当前单词发音：优先预生成 mp3，失败时回退系统语音 */
  async function playWord() {
    if (!word) return
    setSpeaking(true)
    setTtsError(false)
    const ok = await speakWord(word.word, word.id, 0.85, word.audio)
    setSpeaking(false)
    if (!ok) setTtsError(true)
  }

  const placeTile = useCallback(
    (tileId: string, slotIndex?: number) => {
      if (status !== 'answering') return
      setSlots((prev) => {
        const next = prev.map((id) => (id === tileId ? null : id))
        const target =
          slotIndex !== undefined && slotIndex >= 0 && slotIndex < next.length
            ? slotIndex
            : next.findIndex((id) => id === null)
        if (target < 0) return prev
        next[target] = tileId
        return next
      })
    },
    [status],
  )

  // 触摸 / 鼠标拖拽：松手时用落点找槽位；多指或系统取消不能误落字
  useEffect(() => {
    function currentDrag(event: PointerEvent) {
      const drag = dragRef.current
      if (!drag || drag.pointerId !== event.pointerId) return null
      return drag
    }

    function handleCancel(event: PointerEvent) {
      const drag = currentDrag(event)
      if (!drag) return
      dragRef.current = null
      setDragTileId(null)
    }

    function handleUp(event: PointerEvent) {
      const drag = currentDrag(event)
      if (!drag) return
      dragRef.current = null
      setDragTileId(null)
      const moved = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 10
      if (!moved) {
        // 轻点直接填入第一个空槽，不依赖浏览器是否补发 click（触摸端更稳）
        suppressClick.current = true
        window.setTimeout(() => {
          suppressClick.current = false
        }, 0)
        placeTile(drag.tileId)
        return
      }
      const target = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null
      const slot = target?.closest('[data-slot-index]') as HTMLElement | null
      if (!slot) return
      suppressClick.current = true
      placeTile(drag.tileId, Number(slot.dataset.slotIndex))
    }
    window.addEventListener('pointerup', handleUp)
    window.addEventListener('pointercancel', handleCancel)
    return () => {
      window.removeEventListener('pointerup', handleUp)
      window.removeEventListener('pointercancel', handleCancel)
    }
  }, [placeTile])

  // 填满后自动判定
  useEffect(() => {
    if (status !== 'answering') return
    if (slots.length === 0 || slots.some((id) => id === null)) return
    // 把字母填回含固定符号（空格、连字符）的槽位后再比较，短语才能判定正确
    let editableCursor = 0
    const filled = chars.map((char) => {
      if (!isLetterChar(char)) return char
      const tileId = slots[editableCursor] ?? null
      editableCursor += 1
      return tileId ? tileById.get(tileId)?.char ?? '' : ''
    })
    const answer = composeAnswer(layout, filled)
    if (isAnswerCorrect(answer, word?.word ?? '')) {
      setStatus('correct')
      if (game.settings.sound) sfx.correct()
      nextTimer.current = window.setTimeout(() => {
        goNext()
      }, 1300)
    } else {
      setStatus('wrong')
      if (game.settings.sound) sfx.wrong()
      const nextAttempts = attempts + 1
      if (nextAttempts >= MAX_ATTEMPTS) {
        // 连续失败达到上限：只记一次错题，展示答案后自动进入下一个
        setAttempts(nextAttempts)
        if (word) game.recordAnswer(word.id, false)
        setShowAnswer(true)
        nextTimer.current = window.setTimeout(() => {
          goNext()
        }, 2600)
        return
      }
      nextTimer.current = window.setTimeout(() => {
        setSlots(Array.from({ length: fillableCount }, () => null))
        setStatus('answering')
        setAttempts(nextAttempts)
      }, 700)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, status, tileById, word?.id, attempts])

  function goNext() {
    if (nextTimer.current) window.clearTimeout(nextTimer.current)
    stopSpeaking()
    if (index >= words.length - 1) {
      onDone()
      return
    }
    setIndex((value) => value + 1)
  }

  /** 不会：直接记为错题并展示答案，随后自动进入下一个单词 */
  function giveUp() {
    if (!word || status !== 'answering' || showAnswer) return
    stopSpeaking()
    game.recordAnswer(word.id, false)
    if (game.settings.sound) sfx.wrong()
    setStatus('wrong')
    setShowAnswer(true)
    if (nextTimer.current) window.clearTimeout(nextTimer.current)
    nextTimer.current = window.setTimeout(() => {
      goNext()
    }, 2000)
  }

  function removeSlot(slotIndex: number) {
    if (status !== 'answering') return
    setSlots((prev) => {
      const next = [...prev]
      next[slotIndex] = null
      return next
    })
  }

  if (!word) {
    return (
      <PageShell narrow>
        <div className="card px-6 py-10 text-center">
          <p className="text-lg font-bold">没有需要练习的单词</p>
          <button type="button" onClick={onExit} className="btn-primary mt-4 h-12 w-full">
            返回
          </button>
        </div>
      </PageShell>
    )
  }

  const progressPercent = ((index + (status === 'correct' ? 1 : 0)) / words.length) * 100
  const usedIds = new Set(slots.filter((id): id is string => Boolean(id)))
  let slotCursor = -1

  return (
    <PageShell narrow>
      <div className="study-header mb-3 flex items-center gap-3">
        <button
          type="button"
          aria-label="退出练习"
          onClick={onExit}
          className="btn-soft h-10 w-10 shrink-0 rounded-full text-lg"
        >
          ←
        </button>
        <div className="flex-1">
          <div className="mb-1 flex items-center justify-between text-xs font-bold text-[var(--color-ink-soft)]">
            <span className="truncate">{title}</span>
            <span>
              {index + 1} / {words.length}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/70">
            <div
              className="h-full rounded-full bg-[var(--color-primary)] transition-[width] duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </div>

      <div className="mb-3 flex items-center justify-between">
        <span className="rounded-full bg-[#eef1ff] px-3 py-1 text-xs font-extrabold text-[var(--color-primary-deep)]">
          拖字母拼单词
        </span>
        {subtitle && <span className="text-xs text-[var(--color-ink-soft)]">{subtitle}</span>}
      </div>

      <section className={`drag-card card mb-3 px-4 py-4 text-center ${status === 'wrong' ? 'animate-shake' : ''}`}>
        <div className="mb-2 flex justify-center">
          <WordArt word={word} className="drag-art h-24 w-24" emojiClass="text-6xl" />
        </div>
        <p className="drag-meaning text-sm font-bold text-[var(--color-ink-soft)]">{word.meaning}</p>
        {word.phonetic && <p className="mt-1 text-xs text-[var(--color-ink-soft)]">{word.phonetic}</p>}

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => void playWord()}
            disabled={speaking}
            className="btn-soft h-10 rounded-full px-4 text-sm"
          >
            {speaking ? '🔊 播放中…' : '🔊 听发音'}
          </button>
          <button
            type="button"
            onClick={giveUp}
            disabled={status !== 'answering' || showAnswer}
            className="btn-soft h-10 rounded-full px-4 text-sm disabled:opacity-50"
          >
            🤔 不会
          </button>
        </div>
        {ttsError && (
          <p className="mt-2 text-xs text-[#c0392b]">
            语音暂时无法播放，请点击 🔊 再试一次；仍可继续拼写。
          </p>
        )}

        {status === 'correct' ? (
          <p className="mt-3 text-xl font-extrabold text-[#1d9c6d]">
            ✅ <SyllableWord id={word.id} word={word.word} />
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-2">
            {layout.map((group) => (
              <div key={group.start} className="flex max-w-full flex-wrap justify-center gap-1">
                {Array.from({ length: group.length }).map((_, offset) => {
                  const charIndex = group.start + offset
                  const char = chars[charIndex]
                  if (!isLetterChar(char)) {
                    return (
                      <span
                        key={charIndex}
                        className="grid place-items-center text-lg font-extrabold text-[var(--color-ink)]"
                        style={{ width: '0.75rem' }}
                      >
                        {char}
                      </span>
                    )
                  }
                  slotCursor += 1
                  const slotIndex = slotCursor
                  const tileId = slots[slotIndex] ?? null
                  return (
                    <button
                      key={charIndex}
                      type="button"
                      data-slot-index={slotIndex}
                      onClick={() => removeSlot(slotIndex)}
                      className={`grid place-items-center rounded-xl border-2 text-lg font-extrabold transition ${
                        tileId
                          ? 'border-[var(--color-primary)] bg-[#eef1ff] text-[var(--color-primary-deep)]'
                          : 'border-dashed border-[#c9c3e0] bg-white/70'
                      }`}
                      style={{ width: '2.3rem', height: '2.7rem' }}
                    >
                      {tileId ? tileById.get(tileId)?.char ?? '' : ''}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        )}

        {showAnswer && (
          <p className="mt-3 rounded-xl bg-[#fff1f0] px-3 py-2 text-base font-extrabold tracking-wide text-[#c0392b]">
            正确拼写：<SyllableWord id={word.id} word={word.word} />
          </p>
        )}
        {status === 'wrong' && !showAnswer && (
          <p className="mt-2 text-xs font-bold text-[#c0392b]">再试一次，把字母顺序排对哦</p>
        )}
        {status === 'wrong' && showAnswer && (
          <p className="mt-2 text-xs font-bold text-[#c0392b]">已记入错题本，马上进入下一个单词</p>
        )}
        {attempts > 0 && status !== 'correct' && (
          <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">已尝试 {attempts} 次</p>
        )}
      </section>

      <section className="card px-4 py-4">
        <p className="mb-2 text-center text-xs font-bold text-[var(--color-ink-soft)]">
          {status === 'correct' ? '拼对啦，马上进入下一个单词' : '按住字母拖到上方空格，或轻点字母自动填入'}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {tiles.map((tile) => {
            const used = usedIds.has(tile.id)
            return (
              <button
                key={tile.id}
                type="button"
                draggable={false}
                disabled={status !== 'answering' || used}
                onPointerDown={(event: ReactPointerEvent<HTMLButtonElement>) => {
                  if (status !== 'answering' || used) return
                  // 已有手指在拖时，忽略其它 pointer，避免多指相互覆盖或误触发
                  if (dragRef.current && dragRef.current.pointerId !== event.pointerId) return
                  dragRef.current = {
                    tileId: tile.id,
                    pointerId: event.pointerId,
                    startX: event.clientX,
                    startY: event.clientY,
                  }
                  setDragTileId(tile.id)
                }}
                onClick={() => {
                  if (suppressClick.current) {
                    suppressClick.current = false
                    return
                  }
                  placeTile(tile.id)
                }}
                className={`letter-tile grid h-11 w-11 place-items-center rounded-xl border-2 text-lg font-extrabold transition ${
                  used
                    ? 'border-[#d9d5ea] bg-white/40 text-transparent'
                    : dragTileId === tile.id
                      ? 'border-[var(--color-primary)] bg-[#eef1ff] text-[var(--color-primary-deep)]'
                      : 'border-[#c9c3e0] bg-white text-[var(--color-ink)] active:scale-95'
                }`}
                style={{ touchAction: 'none' }}
                aria-label={`字母 ${tile.char}`}
              >
                {used ? '' : tile.char}
              </button>
            )
          })}
        </div>
      </section>

      <div className="study-footer mt-3 flex gap-3">
        <button type="button" onClick={onExit} className="btn-soft h-14 flex-1">
          退出
        </button>
        <button
          type="button"
          onClick={goNext}
          disabled={status !== 'correct'}
          className="btn-primary h-14 flex-[2] disabled:opacity-50"
        >
          {index >= words.length - 1 ? '开始选意思' : '下一个单词 →'}
        </button>
      </div>
    </PageShell>
  )
}
