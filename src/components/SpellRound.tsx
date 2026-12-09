import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import type { QuestionType, WordEntry } from '../types'
import { sfx } from '../services/audio'
import { speakWord, stopSpeaking } from '../services/speech'
import { useGame } from '../store/gameStore'
import { useEffectiveOrientation } from '../utils/orientation'
import { PageShell, WordArt } from './Common'
import LandscapeKeyboard from './LandscapeKeyboard'
import SyllableWord from './SyllableWord'
import {
  composeAnswer,
  fillableCount,
  fixedSlots,
  initialFilled,
  isAnswerCorrect,
  isLetterChar,
  lettersOf,
  questionTypeFor,
  slotLayout,
} from '../utils/spelling'

const TYPE_LABEL: Record<QuestionType, { title: string; hint: string }> = {
  picture: { title: '看图拼单词', hint: '看看图片，用键盘拼出英文单词' },
  listen: { title: '听音拼单词', hint: '听发音，用键盘拼出来' },
  puzzle: { title: '快速拼写', hint: '看中文意思，用键盘拼出单词' },
}

export interface SpellRoundResult {
  correct: number
  total: number
  /** 本轮答错过的单词（答错一次即计入，用于错词回炉与错题本） */
  wrongIds: string[]
  /** 本轮最终没拼出来的单词（重试后改对的不算失败，用于结算统计） */
  failedIds: string[]
}

interface SpellRoundProps {
  words: WordEntry[]
  title: string
  subtitle?: string
  /**
   * 是否在这里写学习进度。
   * 关卡流程传 false：由 SpellingPage 按「每个词一次最终结果」统一记录；
   * 无论开关如何，本组件都只在最终判定时记一次（错误重试不重复计）。
   */
  recordProgress?: boolean
  onFinish: (result: SpellRoundResult) => void
  onExit: () => void
}

export default function SpellRound({
  words,
  title,
  subtitle,
  recordProgress = true,
  onFinish,
  onExit,
}: SpellRoundProps) {
  const game = useGame()
  const orientation = useEffectiveOrientation()
  // 横屏（含伪横屏）禁用系统输入法，改用应用内键盘：系统键盘不会跟随页面旋转
  const virtualKeyboard = orientation !== 'portrait'

  const [index, setIndex] = useState(0)
  const word = words[index]
  const layout = useMemo(() => (word ? slotLayout(word.word) : []), [word])
  const fixed = useMemo(() => (word ? fixedSlots(word.word) : []), [word])
  const letterCount = word ? fillableCount(word.word) : 0

  // 题型由题号直接推导：写进 state 再由 effect 同步会造成首帧题型闪烁
  // 没有插画的词条不出「看图拼写」题（题面会是空白），改用听音与快速拼写
  const hasPicture = Boolean(word?.image)
  const type = questionTypeFor(index, words.length, hasPicture)
  const [typed, setTyped] = useState('')
  const [attempts, setAttempts] = useState(0)
  const [status, setStatus] = useState<'answering' | 'correct' | 'wrong'>('answering')
  const [checkedKey, setCheckedKey] = useState('')
  const [showAnswer, setShowAnswer] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [ttsError, setTtsError] = useState(false)

  const inputRef = useRef<HTMLInputElement>(null)
  const correctRef = useRef(0)
  const wrongIdsRef = useRef<Set<string>>(new Set())
  // 最终没拼出来的词：重试后改对的不算失败
  const failedIdsRef = useRef<Set<string>>(new Set())
  const advancingRef = useRef(false)
  const finishedRef = useRef(false)
  const resetTimer = useRef<number | null>(null)

  /** 已输入的字母按顺序填进可填槽位（连字符等固定符号保持预填） */
  const filled = useMemo(() => {
    if (!word) return []
    const result = initialFilled(word.word)
    let cursor = 0
    for (let slot = 0; slot < result.length && cursor < typed.length; slot += 1) {
      if (fixed[slot]) continue
      result[slot] = typed[cursor]
      cursor += 1
    }
    return result
  }, [word, typed, fixed])

  const answerComplete = letterCount > 0 && typed.length >= letterCount
  const inputKey = typed

  // 切题：初始化状态并聚焦输入框（PC 直接键盘输入；移动端点击方框唤起系统键盘）
  useEffect(() => {
    if (!word) return
    setTyped('')
    setAttempts(0)
    setStatus('answering')
    setCheckedKey('')
    setShowAnswer(false)
    advancingRef.current = false
    if (game.settings.autoSpeak && questionTypeFor(index, words.length, hasPicture) === 'listen') {
      void playWord(word.word, word.id, true, word.audio)
    }
    const focusTimer = virtualKeyboard ? null : window.setTimeout(() => inputRef.current?.focus(), 50)
    return () => {
      if (focusTimer) window.clearTimeout(focusTimer)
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

  async function playWord(text: string, wordId?: string, silent = false, audio?: string) {
    setSpeaking(true)
    if (!silent) setTtsError(false)
    const ok = await speakWord(text, wordId, 0.85, audio)
    setSpeaking(false)
    // 自动播放被系统拦截时静默降级，等孩子主动点"听发音"
    if (!ok && !silent) setTtsError(true)
  }

  function handleTyping(event: ChangeEvent<HTMLInputElement>) {
    if (status === 'correct' || showAnswer) return
    const letters = event.target.value
      .toLowerCase()
      .replace(/[^a-z]/g, '')
      .slice(0, letterCount)
    // 删到不满长度时清空"已判定"标记：否则"改回原样"会卡住不再判定
    if (letters.length < letterCount) setCheckedKey('')
    setTyped(letters)
  }

  function resetInput() {
    setTyped('')
    setCheckedKey('')
  }

  /** 内置键盘：追加一个字母 */
  function appendLetter(letter: string) {
    if (status === 'correct' || showAnswer) return
    setTyped((prev) => (prev.length >= letterCount ? prev : prev + letter))
    setCheckedKey('')
  }

  /** 内置键盘：删除最后一个字母 */
  function deleteLetter() {
    if (status === 'correct' || showAnswer) return
    setTyped((prev) => prev.slice(0, -1))
    setCheckedKey('')
  }

  /** 不会：直接记为错词并展示答案，随后自动进入下一个 */
  function giveUp() {
    if (!word || status === 'correct' || showAnswer) return
    wrongIdsRef.current.add(word.id)
    failedIdsRef.current.add(word.id)
    if (recordProgress) game.recordAnswer(word.id, false)
    if (game.settings.sound) sfx.wrong()
    setStatus('wrong')
    setShowAnswer(true)
    if (resetTimer.current) window.clearTimeout(resetTimer.current)
    resetTimer.current = window.setTimeout(() => goNext(), 1800)
  }

  function evaluate() {
    if (!word || !answerComplete) return
    const input = composeAnswer(layout, filled)
    const correct = isAnswerCorrect(input, word.word, word.acceptedAnswers)
    setCheckedKey(inputKey)

    if (correct) {
      setStatus('correct')
      correctRef.current += 1
      if (recordProgress) game.recordAnswer(word.id, true)
      if (game.settings.sound) sfx.correct()
      if (game.settings.autoSpeak) void playWord(word.word, word.id, true, word.audio)
      return
    }

    const nextAttempts = attempts + 1
    setAttempts(nextAttempts)
    setStatus('wrong')
    wrongIdsRef.current.add(word.id)
    if (game.settings.sound) sfx.wrong()
    // 输错即清空所有输入，孩子不用手动删除就能重新拼
    resetInput()

    if (nextAttempts >= 3) {
      // 连续 3 次错误：判定这个词没拼出来，这时才记一次失败（错误重试不重复计）
      failedIdsRef.current.add(word.id)
      if (recordProgress) game.recordAnswer(word.id, false)
      // 展示正确拼写，3 秒后自动进入下一个单词（错词已记入错题本）
      setShowAnswer(true)
      if (resetTimer.current) window.clearTimeout(resetTimer.current)
      resetTimer.current = window.setTimeout(() => {
        goNext()
      }, 3000)
      return
    }

    if (resetTimer.current) window.clearTimeout(resetTimer.current)
    resetTimer.current = window.setTimeout(() => {
      setStatus('answering')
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
      failedIds: [...failedIdsRef.current],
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
  const showLetterHint = attempts >= 2 && status !== 'correct'
  // 提示第二个字母而不是首字母：首字母太容易被直接猜到
  // 与槽位规则一致，跳过连字符、空格等固定符号，避免提示出 “-” 或空白
  const spellLetters = lettersOf(word.word).filter(isLetterChar)
  const secondLetter = spellLetters.length > 1 ? spellLetters[1].toLowerCase() : ''
  const inputLocked = status === 'correct' || showAnswer

  return (
    <PageShell narrow>
      <div className="spell-header mb-3 flex items-center gap-3">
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

      <div className="spell-type-row mb-3 flex items-center justify-between">
        <span className="rounded-full bg-[#eef1ff] px-3 py-1 text-xs font-extrabold text-[var(--color-primary-deep)]">
          {label.title}
        </span>
        <span className="text-xs text-[var(--color-ink-soft)]">{subtitle ?? '连续答对会延长复习间隔'}</span>
      </div>

      <div className="spell-body">
      <section
        className={`spell-face card mb-4 px-5 py-6 text-center ${status === 'wrong' ? 'animate-shake' : 'animate-pop'}`}
      >
        {/* 三种题型给出不同的线索：看图 / 听音 / 看中文意思，互不重复 */}
        {type === 'picture' && (
          <div className="mb-2 flex justify-center">
            <WordArt word={word} className="word-art h-28 w-28" emojiClass="text-7xl" />
          </div>
        )}

        <p className="spell-face-hint text-sm font-bold text-[var(--color-ink-soft)]">{label.hint}</p>
        {type === 'puzzle' && <p className="spell-face-meaning mt-2 text-2xl font-extrabold">{word.meaning}</p>}
        {type === 'listen' && <p className="spell-face-sub mt-1 text-xs text-[var(--color-ink-soft)]">先听发音再拼写</p>}
        {type === 'picture' && (
          <p className="spell-face-sub mt-1 text-xs text-[var(--color-ink-soft)]">根据图片拼出英文单词</p>
        )}

        <div className="mt-3 flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => void playWord(word.word, word.id, false, word.audio)}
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
            正确拼写：<SyllableWord id={word.id} word={word.word} />
          </p>
        )}

        {showLetterHint && !showAnswer && (
          <p className="mt-3 text-xs font-bold text-[var(--color-primary-deep)]">
            提示：共 {letterCount} 个字母{word.word.includes(' ') ? '，空格不用输入' : ''}
            {secondLetter ? `，第二个字母是 “${secondLetter}”` : ''}
          </p>
        )}

        {status === 'correct' && (
          <p className="mt-3 text-base font-extrabold text-[#1d9c6d]">
            ✅ 太棒了！<SyllableWord id={word.id} word={word.word} /> · {word.phonetic}
          </p>
        )}
      </section>

      <section className="spell-input card mb-4 px-4 py-5">
        <div className="relative">
          <input
            ref={inputRef}
            value={typed}
            onChange={handleTyping}
            disabled={inputLocked}
            readOnly={virtualKeyboard}
            type="text"
            inputMode="text"
            lang="en"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="done"
            aria-label="输入英文单词，输入完整后自动判定"
            className="absolute inset-0 z-10 h-full w-full cursor-text rounded-xl bg-transparent text-transparent caret-transparent opacity-0"
          />
          <div className="spell-slots mx-auto flex max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-2">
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
        </div>

        <p className="spell-tip mt-3 text-center text-xs font-bold text-[var(--color-ink-soft)]">
          {virtualKeyboard ? '点击下方字母键拼写，输满后自动判定' : '点击方框，用键盘直接输入字母；输入完整会自动判定'}
        </p>

        {virtualKeyboard && (
          <LandscapeKeyboard
            digits={false}
            onKey={appendLetter}
            onDelete={deleteLetter}
            disabled={inputLocked}
          />
        )}

        <div className="spell-actions mt-4 flex items-center justify-center gap-3">
          {!virtualKeyboard && (
            <button
              type="button"
              onClick={() => inputRef.current?.focus()}
              className="btn-soft h-11 px-5 text-sm"
            >
              ⌨️ 键盘输入
            </button>
          )}
          <button
            type="button"
            onClick={() => void playWord(word.word, word.id, false, word.audio)}
            disabled={speaking}
            className="btn-soft h-11 px-5 text-sm"
          >
            🔁 再听一次
          </button>
        </div>
      </section>
      </div>

      <div className="spell-footer flex gap-3">
        <button type="button" onClick={onExit} className="btn-soft h-14 flex-1">
          退出
        </button>
        <button
          type="button"
          onClick={giveUp}
          disabled={status === 'correct' || showAnswer}
          className="btn-soft h-14 flex-1 disabled:opacity-50"
        >
          不会
        </button>
        <button
          type="button"
          onClick={goNext}
          disabled={status !== 'correct'}
          className="btn-soft h-14 flex-1 disabled:opacity-50"
        >
          {index >= words.length - 1 ? '完成本轮' : '下一个单词 →'}
        </button>
      </div>
    </PageShell>
  )
}
