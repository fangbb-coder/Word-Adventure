import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { sfx } from '../services/audio'
import { speakWord, stopSpeaking } from '../services/speech'
import { useGame } from '../store/gameStore'
import { useTextbook } from '../store/textbookStore'
import type { WordEntry } from '../types'
import { buildMeaningOptions, type MeaningOption } from '../utils/meaning'
import { PageShell } from './Common'
import SyllableWord from './SyllableWord'

export interface MeaningRoundResult {
  correct: number
  total: number
  /** 本轮选错过的单词 */
  wrongIds: string[]
}

interface MeaningRoundProps {
  words: WordEntry[]
  title: string
  subtitle?: string
  /**
   * 是否在这里写学习进度。
   * 关卡流程传 false：由 SpellingPage 按「每个词一次最终结果」统一记录，
   * 避免意思题和拼写题把同一个词记两遍。
   */
  recordProgress?: boolean
  onFinish: (result: MeaningRoundResult) => void
  onExit: () => void
}

interface DragState {
  optionId: string
  pointerId: number
  startX: number
  startY: number
  x: number
  y: number
  moved: boolean
}

/** 拖动超过该距离才算"拖拽"，否则按点击处理 */
const DRAG_THRESHOLD = 8

function isInside(rect: DOMRect, x: number, y: number): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
}

/**
 * 单词汉语意思选择题：把正确的汉语意思拖进上方答题框。
 * 拖拽基于 Pointer Events，鼠标、触屏、手写笔通用；轻点卡片也会视为选中，
 * 方便在"拖不动"的设备上作答。
 */
export default function MeaningRound({
  words,
  title,
  subtitle,
  recordProgress = true,
  onFinish,
  onExit,
}: MeaningRoundProps) {
  const game = useGame()

  const textbook = useTextbook((state) => state.textbook)
  const [index, setIndex] = useState(0)
  const word = words[index]
  const question = useMemo(
    () => (word ? buildMeaningOptions(word, textbook.words) : null),
    [word, textbook.words],
  )

  const [status, setStatus] = useState<'answering' | 'correct' | 'wrong'>('answering')
  const [selected, setSelected] = useState<MeaningOption | null>(null)
  const [drag, setDrag] = useState<DragState | null>(null)
  const [overDrop, setOverDrop] = useState(false)
  const [speaking, setSpeaking] = useState(false)

  const dropRef = useRef<HTMLDivElement>(null)
  const correctRef = useRef(0)
  const wrongIdsRef = useRef<Set<string>>(new Set())
  const advancingRef = useRef(false)
  const finishedRef = useRef(false)
  const timerRef = useRef<number | null>(null)

  // 切题：重置状态并在开启自动播报时读一遍单词
  useEffect(() => {
    setStatus('answering')
    setSelected(null)
    setDrag(null)
    setOverDrop(false)
    advancingRef.current = false
    if (word && game.settings.autoSpeak) void playWord(word)
    return () => {
      stopSpeaking()
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, word?.id])

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
      stopSpeaking()
    }
  }, [])

  async function playWord(target: WordEntry) {
    setSpeaking(true)
    await speakWord(target.word, target.id, 0.85, target.audio)
    setSpeaking(false)
  }

  function goNext() {
    if (advancingRef.current) return
    advancingRef.current = true
    stopSpeaking()
    if (index >= words.length - 1) {
      finish()
      return
    }
    setIndex((value) => value + 1)
  }

  function finish() {
    if (finishedRef.current) return
    finishedRef.current = true
    stopSpeaking()
    onFinish({
      correct: correctRef.current,
      total: words.length,
      wrongIds: [...wrongIdsRef.current],
    })
  }

  function submit(option: MeaningOption) {
    if (!word || !question || status !== 'answering') return
    setSelected(option)
    const right = option.meaning === word.meaning

    if (right) {
      correctRef.current += 1
      setStatus('correct')
      if (recordProgress) game.recordAnswer(word.id, true)
      if (game.settings.sound) sfx.correct()
      if (game.settings.autoSpeak) void playWord(word)
      if (timerRef.current) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => goNext(), 1500)
      return
    }

    wrongIdsRef.current.add(word.id)
    setStatus('wrong')
    if (recordProgress) game.recordAnswer(word.id, false)
    if (game.settings.sound) sfx.wrong()
    if (timerRef.current) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => goNext(), 2200)
  }

  function startDrag(event: ReactPointerEvent<HTMLButtonElement>, option: MeaningOption) {
    if (status !== 'answering') return
    event.preventDefault()
    try {
      // 捕获指针：手指滑出卡片后仍能收到移动与抬起事件
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // 个别 WebView 不支持指针捕获，退化为普通点击作答
    }
    setDrag({
      optionId: option.id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      moved: false,
    })
    setOverDrop(false)
  }

  function moveDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const zone = dropRef.current?.getBoundingClientRect()
    if (zone) setOverDrop(isInside(zone, event.clientX, event.clientY))
    setDrag((current) => {
      if (!current || current.pointerId !== event.pointerId) return current
      const moved =
        current.moved ||
        Math.hypot(event.clientX - current.startX, event.clientY - current.startY) > DRAG_THRESHOLD
      return { ...current, x: event.clientX, y: event.clientY, moved }
    })
  }

  function endDrag(event: ReactPointerEvent<HTMLButtonElement>, option: MeaningOption) {
    if (!drag || drag.optionId !== option.id) return
    const zone = dropRef.current?.getBoundingClientRect()
    const inside = zone ? isInside(zone, event.clientX, event.clientY) : false
    const shouldSubmit = inside || !drag.moved
    setDrag(null)
    setOverDrop(false)
    if (shouldSubmit) submit(option)
  }

  function cancelDrag() {
    setDrag(null)
    setOverDrop(false)
  }

  if (!word || !question) {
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
  const revealed = status !== 'answering'

  return (
    <PageShell narrow>
      <div className="mb-3 flex items-center gap-3">
        <button
          type="button"
          aria-label="退出关卡"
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
        <span className="rounded-full bg-[#fff3d6] px-3 py-1 text-xs font-extrabold text-[#a4711b]">
          选意思
        </span>
        <span className="text-xs text-[var(--color-ink-soft)]">{subtitle ?? '把正确的汉语意思拖进框里'}</span>
      </div>

      <div className="meaning-body">
      <div className="meaning-left">
      <section
        className={`meaning-card card mb-4 px-5 py-6 text-center ${status === 'wrong' ? 'animate-shake' : 'animate-pop'}`}
      >
        {/* 不给图片和"它的汉语意思是"提示，避免直接看图猜答案 */}
        <div className="meaning-wordbox">
          <p className="meaning-word mt-2 text-3xl font-extrabold tracking-wide">
            <SyllableWord id={word.id} word={word.word} />
          </p>
          {word.phonetic && (
            <p className="meaning-phonetic mt-1 text-sm font-bold text-[var(--color-ink-soft)]">{word.phonetic}</p>
          )}
        </div>
        <div className="meaning-sound mt-3 flex justify-center">
          <button
            type="button"
            onClick={() => void playWord(word)}
            disabled={speaking}
            className="btn-soft h-11 rounded-full px-4 text-sm"
          >
            {speaking ? '🔊 播放中…' : '🔊 听发音'}
          </button>
        </div>
      </section>

      <div
        ref={dropRef}
        className={`meaning-drop mb-3 grid min-h-[76px] place-items-center rounded-[18px] border-[3px] px-4 py-3 text-center transition ${
          overDrop
            ? 'scale-[1.02] border-[var(--color-primary)] bg-[#eef1ff]'
            : status === 'correct'
              ? 'border-[#57d3a7] bg-[#eafaf3]'
              : status === 'wrong'
                ? 'border-[#f08a7c] bg-[#fff1f0]'
                : 'border-dashed border-[#c9c3e0] bg-white/60'
        }`}
      >
        {selected ? (
          <span
            className={`text-base font-extrabold ${
              status === 'wrong' ? 'text-[#c0392b]' : 'text-[#1d9c6d]'
            }`}
          >
            {selected.meaning}
          </span>
        ) : (
          <span className="text-sm font-bold text-[var(--color-ink-soft)]">
            👆 把正确的汉语意思拖到这里
          </span>
        )}
      </div>
      </div>

      <div className="meaning-right">
      {status === 'correct' && (
        <p className="mb-3 text-center text-sm font-extrabold text-[#1d9c6d]">
          ✅ 答对啦！<SyllableWord id={word.id} word={word.word} /> 就是「{word.meaning}」
        </p>
      )}
      {status === 'wrong' && (
        <p className="mb-3 text-center text-sm font-extrabold text-[#c0392b]">
          正确答案是「{word.meaning}」，记住它哦
        </p>
      )}

      <div className="meaning-options grid grid-cols-2 gap-3">
        {question.options.map((option) => {
          const isAnswer = option.meaning === word.meaning
          const isSelected = selected?.id === option.id
          const isDragging = drag?.optionId === option.id
          let tone =
            'border-white bg-white text-[var(--color-ink)] shadow-[0_6px_16px_rgba(84,74,140,0.14)]'
          if (revealed && isAnswer) {
            tone = 'border-[#57d3a7] bg-[#eafaf3] text-[#1d9c6d]'
          } else if (revealed && isSelected) {
            tone = 'border-[#f08a7c] bg-[#fff1f0] text-[#c0392b]'
          }
          return (
            <button
              key={option.id}
              type="button"
              disabled={revealed}
              onPointerDown={(event) => startDrag(event, option)}
              onPointerMove={moveDrag}
              onPointerUp={(event) => endDrag(event, option)}
              onPointerCancel={cancelDrag}
              onClick={(event) => {
                // 指针操作已在 pointerup 提交；detail=0 是键盘/辅助技术触发的 click。
                if (event.detail === 0) submit(option)
              }}
              style={{ touchAction: 'none' }}
              className={`select-none rounded-2xl border-2 px-3 py-4 text-center text-sm font-extrabold transition ${
                revealed ? '' : 'active:scale-95'
              } ${tone} ${isDragging ? 'opacity-40' : ''}`}
            >
              {option.meaning}
            </button>
          )
        })}
      </div>

      <div className="meaning-footer mt-4 flex gap-3">
        <button type="button" onClick={onExit} className="btn-soft h-14 flex-1">
          退出
        </button>
        <button
          type="button"
          onClick={goNext}
          disabled={!revealed}
          className="btn-soft h-14 flex-1 disabled:opacity-50"
        >
          {index >= words.length - 1 ? '完成这一轮' : '下一个单词 →'}
        </button>
      </div>
      </div>
      </div>
    </PageShell>
  )
}
