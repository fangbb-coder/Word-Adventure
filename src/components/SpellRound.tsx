import { useEffect, useMemo, useRef, useState } from 'react'
import type { QuestionType, WordEntry } from '../types'
import { sfx } from '../services/audio'
import { speakWord, stopSpeaking } from '../services/speech'
import { useGame } from '../store/gameStore'
import { PageShell, WordArt } from './Common'
import {
  buildLetterTiles,
  composeAnswer,
  fillableCount,
  fixedSlots,
  initialFilled,
  isAnswerCorrect,
  questionTypeFor,
  slotCount,
  slotLayout,
  type LetterTile,
} from '../utils/spelling'

const TYPE_LABEL: Record<QuestionType, { title: string; hint: string }> = {
  picture: { title: '看图拼单词', hint: '看看图片，拼出英文单词' },
  listen: { title: '听音拼单词', hint: '听发音，试着拼出来' },
  puzzle: { title: '字母拼图', hint: '把打乱的字母排成正确顺序' },
}

function decoyCountFor(word: WordEntry): number {
  if (word.word.includes(' ')) return 1
  return word.difficulty >= 3 ? 3 : 2
}

export interface SpellRoundResult {
  correct: number
  total: number
  /** 本轮答错过的单词（答错一次即计入，用于错词回炉与错题本） */
  wrongIds: string[]
}

interface SpellRoundProps {
  words: WordEntry[]
  title: string
  subtitle?: string
  onFinish: (result: SpellRoundResult) => void
  onExit: () => void
}

export default function SpellRound({ words, title, subtitle, onFinish, onExit }: SpellRoundProps) {
  const game = useGame()

  const [index, setIndex] = useState(0)
  const word = words[index]
  const layout = useMemo(() => (word ? slotLayout(word.word) : []), [word])
  const totalSlots = word ? slotCount(word.word) : 0
  const fixed = useMemo(() => (word ? fixedSlots(word.word) : []), [word])
  const letterCount = word ? fillableCount(word.word) : 0

  const [type, setType] = useState<QuestionType>('picture')
  const [tiles, setTiles] = useState<LetterTile[]>([])
  const [filled, setFilled] = useState<(string | null)[]>([])
  const [used, setUsed] = useState<string[]>([])
  const [attempts, setAttempts] = useState(0)
  const [status, setStatus] = useState<'answering' | 'correct' | 'wrong'>('answering')
  const [checkedKey, setCheckedKey] = useState('')
  const [showAnswer, setShowAnswer] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [ttsError, setTtsError] = useState(false)

  const correctRef = useRef(0)
  const wrongIdsRef = useRef<Set<string>>(new Set())
  const advancingRef = useRef(false)
  const finishedRef = useRef(false)
  const resetTimer = useRef<number | null>(null)

  const answerComplete = totalSlots > 0 && filled.every((char) => char !== null)
  const inputKey = filled.join('|')

  // 切题：初始化字母池与状态，听音题自动播放
  useEffect(() => {
    if (!word) return
    setType(questionTypeFor(index, words.length))
    setTiles(buildLetterTiles(word.word, decoyCountFor(word)))
    setFilled(initialFilled(word.word))
    setUsed([])
    setAttempts(0)
    setStatus('answering')
    setCheckedKey('')
    setShowAnswer(false)
    advancingRef.current = false
    if (game.settings.autoSpeak && questionTypeFor(index, words.length) === 'listen') {
      void playWord(word.word, word.id, true)
    }
    return () => {
      stopSpeaking()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, word?.id])

  useEffect(() => {
    return () => {
      if (resetTimer.current) window.clearTimeout(resetTimer.current)
      stopSpeaking()
    }
  }, [])

  useEffect(() => {
    if (status !== 'correct') return
    const timer = window.setTimeout(() => goNext(), 1500)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status])

  useEffect(() => {
    if (!answerComplete || status !== 'answering' || showAnswer) return
    if (inputKey === checkedKey) return
    const timer = window.setTimeout(() => evaluate(), 320)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answerComplete, inputKey, status, showAnswer, checkedKey])

  async function playWord(text: string, wordId?: string, silent = false) {
    setSpeaking(true)
    if (!silent) setTtsError(false)
    const ok = await speakWord(text, wordId)
    setSpeaking(false)
    // 自动播放被系统拦截时静默降级，等孩子主动点"听发音"
    if (!ok && !silent) setTtsError(true)
  }

  function pickTile(tile: LetterTile) {
    if (status !== 'answering' || showAnswer || used.includes(tile.id)) return
    const emptyIndex = filled.findIndex((char) => char === null)
    if (emptyIndex < 0) return
    const next = [...filled]
    next[emptyIndex] = tile.char
    setFilled(next)
    setUsed([...used, tile.id])
    if (game.settings.sound) sfx.tap()
  }

  function undo() {
    if (status !== 'answering' || showAnswer || used.length === 0) return
    const slotIndex = filled.findLastIndex((char, index) => char !== null && !fixed[index])
    if (slotIndex < 0) return
    const next = [...filled]
    next[slotIndex] = null
    setFilled(next)
    setUsed(used.slice(0, -1))
  }

  function resetInput() {
    setFilled(initialFilled(word.word))
    setUsed([])
  }

  function evaluate() {
    if (!word || !answerComplete) return
    const input = composeAnswer(layout, filled)
    const correct = isAnswerCorrect(input, word.word, word.acceptedAnswers)
    setCheckedKey(inputKey)

    if (correct) {
      setStatus('correct')
      correctRef.current += 1
      game.recordAnswer(word.id, true)
      if (game.settings.sound) sfx.correct()
      if (game.settings.autoSpeak) void playWord(word.word, word.id, true)
      return
    }

    const nextAttempts = attempts + 1
    setAttempts(nextAttempts)
    setStatus('wrong')
    wrongIdsRef.current.add(word.id)
    game.recordAnswer(word.id, false)
    if (game.settings.sound) sfx.wrong()

    if (nextAttempts >= 3) {
      // 连续 3 次错误：展示正确拼写，3 秒后自动进入下一个单词（错词已记入错题本）
      setShowAnswer(true)
      if (resetTimer.current) window.clearTimeout(resetTimer.current)
      resetTimer.current = window.setTimeout(() => {
        goNext()
      }, 3000)
      return
    }

    if (nextAttempts === 2) {
      // 第二次错误：清空并保留提示，帮助孩子重新观察
      resetInput()
    }
    if (resetTimer.current) window.clearTimeout(resetTimer.current)
    resetTimer.current = window.setTimeout(() => {
      setStatus('answering')
      setCheckedKey('')
    }, 700)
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

  if (!word) {
    return (
      <PageShell narrow>
        <div className="card px-6 py-10 text-center">
          <p className="text-lg font-bold">没有找到要练习的单词</p>
          <button type="button" onClick={onExit} className="btn-primary mt-4 h-12 w-full">
            返回
          </button>
        </div>
      </PageShell>
    )
  }

  const label = TYPE_LABEL[type]
  const progressPercent = ((index + (status === 'correct' ? 1 : 0)) / words.length) * 100
  const showHintFirstLetter = attempts >= 2 && status !== 'correct'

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
        <span className="rounded-full bg-[#eef1ff] px-3 py-1 text-xs font-extrabold text-[var(--color-primary-deep)]">
          {label.title}
        </span>
        <span className="text-xs text-[var(--color-ink-soft)]">{subtitle ?? '连续答对会延长复习间隔'}</span>
      </div>

      <section
        className={`card mb-4 px-5 py-6 text-center ${status === 'wrong' ? 'animate-shake' : 'animate-pop'}`}
      >
        {type !== 'listen' && (
          <div className="mb-2 flex justify-center">
            <WordArt word={word} className="h-28 w-28" emojiClass="text-7xl" />
          </div>
        )}

        <p className="text-sm font-bold text-[var(--color-ink-soft)]">{label.hint}</p>
        <p className="mt-2 text-2xl font-extrabold">{word.meaning}</p>
        {type === 'listen' && <p className="mt-1 text-xs text-[var(--color-ink-soft)]">先听发音再拼写</p>}

        <div className="mt-3 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => void playWord(word.word, word.id)}
            disabled={speaking}
            className="btn-soft h-11 rounded-full px-4 text-sm"
          >
            {speaking ? '🔊 播放中…' : '🔊 听发音'}
          </button>
          {attempts > 0 && (
            <span className="rounded-full bg-[#fff3d6] px-3 py-1 text-xs font-bold text-[#a4711b]">
              已尝试 {attempts} 次
            </span>
          )}
        </div>
        {ttsError && (
          <p className="mt-2 text-xs text-[#c0392b]">
            语音暂时无法播放，请点击 🔊 再试一次；仍可继续拼写。
          </p>
        )}

        {showAnswer && (
          <p className="mt-3 rounded-xl bg-[#fff1f0] px-3 py-2 text-lg font-extrabold tracking-wide text-[#c0392b]">
            正确拼写：{word.word}
          </p>
        )}

        {showHintFirstLetter && !showAnswer && (
          <p className="mt-3 text-xs font-bold text-[var(--color-primary-deep)]">
            提示：共 {letterCount} 个字母{word.word.includes(' ') ? '（含空格）' : ''}，以 “{word.word[0]}” 开头
          </p>
        )}

        {status === 'correct' && (
          <p className="mt-3 text-base font-extrabold text-[#1d9c6d]">
            ✅ 太棒了！{word.word} · {word.phonetic}
          </p>
        )}
      </section>

      <section className="card mb-4 px-4 py-5">
        <div className="flex max-w-full flex-wrap items-center justify-center gap-x-4 gap-y-2">
          {layout.map((group) => (
            <div key={group.start} className="flex max-w-full flex-wrap justify-center gap-1 sm:gap-1.5">
              {Array.from({ length: group.length }).map((_, offset) => {
                const slotIndex = group.start + offset
                const char = filled[slotIndex]
                const isFixed = fixed[slotIndex]
                return (
                  <span
                    key={slotIndex}
                    style={{
                      width: isFixed ? 'clamp(8px, 3.5vw, 20px)' : 'clamp(18px, 6.5vw, 40px)',
                      height: 'clamp(36px, 11vw, 48px)',
                      fontSize: 'clamp(14px, 4vw, 18px)',
                    }}
                    className={
                      isFixed
                        ? 'grid place-items-center font-extrabold text-[var(--color-ink)]'
                        : `grid place-items-center rounded-xl border-2 font-extrabold ${
                            char
                              ? 'border-[var(--color-primary)] bg-[#eef1ff] text-[var(--color-primary-deep)]'
                              : 'border-dashed border-[#c9c3e0] bg-white/70 text-transparent'
                          }`
                    }
                  >
                    {char ?? '·'}
                  </span>
                )
              })}
            </div>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {tiles.map((tile) => {
            const isUsed = used.includes(tile.id)
            return (
              <button
                key={tile.id}
                type="button"
                disabled={isUsed || status === 'correct' || showAnswer}
                onClick={() => pickTile(tile)}
                className={`grid h-12 w-10 place-items-center rounded-xl border-2 text-lg font-extrabold transition sm:h-14 sm:w-12 sm:text-xl ${
                  isUsed
                    ? 'border-transparent bg-white/40 text-transparent'
                    : 'border-white bg-white text-[var(--color-ink)] shadow-[0_4px_12px_rgba(84,74,140,0.14)] active:scale-95'
                }`}
              >
                {tile.char}
              </button>
            )
          })}
        </div>

        <div className="mt-4 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={undo}
            disabled={used.length === 0 || status !== 'answering'}
            className="btn-soft h-11 px-5 text-sm"
          >
            ⌫ 撤回
          </button>
          <button
            type="button"
            onClick={() => void playWord(word.word, word.id)}
            disabled={speaking}
            className="btn-soft h-11 px-5 text-sm"
          >
            🔁 再听一次
          </button>
        </div>
      </section>

      <div className="flex gap-3">
        <button type="button" onClick={onExit} className="btn-soft h-14 flex-1">
          退出
        </button>
        <button
          type="button"
          onClick={goNext}
          disabled={status !== 'correct'}
          className={`h-14 flex-[2] rounded-[18px] font-extrabold ${
            status === 'correct' ? 'btn-primary' : 'bg-white/60 text-[var(--color-ink-soft)]'
          }`}
        >
          {index >= words.length - 1 ? '完成本轮' : '下一个单词 →'}
        </button>
      </div>
    </PageShell>
  )
}
