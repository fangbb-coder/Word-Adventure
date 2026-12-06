import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { SYLLABLES } from '../data/syllables'
import { getSyllableTable, isSyllableTableReady, subscribeSyllables, syllableGroupsFor } from '../services/syllables'
import { speakWord, stopSpeaking } from '../services/speech'
import { useGame } from '../store/gameStore'
import type { WordEntry } from '../types'
import { PageShell, WordArt } from './Common'

/** 音节配色循环：同一单词内相邻音节颜色不同，帮助孩子感受音节切分 */
const SYLLABLE_COLORS = ['#4a63d8', '#d9702e', '#1d9c6d', '#b0447e', '#7a5af8']

interface StudyRoundProps {
  words: WordEntry[]
  title: string
  subtitle?: string
  doneLabel?: string
  onDone: () => void
  onExit: () => void
}

export default function StudyRound({
  words,
  title,
  subtitle,
  doneLabel = '开始拼写',
  onDone,
  onExit,
}: StudyRoundProps) {
  const game = useGame()
  const syllableTable = useSyncExternalStore(subscribeSyllables, getSyllableTable, getSyllableTable)
  const [index, setIndex] = useState(0)
  const [speaking, setSpeaking] = useState(false)

  const word = words[index]
  const progressPercent = ((index + 1) / Math.max(1, words.length)) * 100

  // 音节分组：音节表就绪后用全量表，否则先用内置人工校对的 110 条
  const groups = useMemo(() => {
    if (!word) return []
    if (!isSyllableTableReady()) return SYLLABLES[word.id] ?? [[word.word]]
    return syllableGroupsFor(word.word, syllableTable)
  }, [word, syllableTable])

  // 进入学习页自动播报第一个单词（首次点击已解锁音频）
  useEffect(() => {
    if (game.settings.autoSpeak && words[0]) void play(words[0])
    return () => {
      stopSpeaking()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function play(target: WordEntry) {
    setSpeaking(true)
    await speakWord(target.word, target.id, 0.85, target.audio)
    setSpeaking(false)
  }

  function next() {
    if (index >= words.length - 1) {
      stopSpeaking()
      onDone()
      return
    }
    const nextIndex = index + 1
    setIndex(nextIndex)
    if (game.settings.autoSpeak) void play(words[nextIndex])
  }

  function prev() {
    if (index <= 0) return
    stopSpeaking()
    setIndex(index - 1)
  }

  if (!word) {
    return (
      <PageShell narrow>
        <div className="card px-6 py-10 text-center">
          <p className="text-lg font-bold">没有需要学习的单词</p>
          <button type="button" onClick={onExit} className="btn-primary mt-4 h-12 w-full">
            返回
          </button>
        </div>
      </PageShell>
    )
  }

  let syllableCursor = 0

  return (
    <PageShell narrow>
      <div className="study-header mb-3 flex items-center gap-3">
        <button
          type="button"
          aria-label="退出学习"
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

      <div className="study-type-row mb-3 flex items-center justify-between">
        <span className="rounded-full bg-[#eef1ff] px-3 py-1 text-xs font-extrabold text-[var(--color-primary-deep)]">
          先认一认
        </span>
        {subtitle && <span className="text-xs text-[var(--color-ink-soft)]">{subtitle}</span>}
      </div>

      <section className="study-card card mb-4 px-5 py-6 text-center">
        <div className="mb-2 flex justify-center">
          <WordArt word={word} className="h-28 w-28" emojiClass="text-7xl" />
        </div>

        <p className="mt-2 text-sm font-bold text-[var(--color-ink-soft)]">{word.meaning}</p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          {groups.map((group, groupIndex) => (
            <span key={groupIndex} className="flex items-end">
              {group.map((syllable) => {
                const color = SYLLABLE_COLORS[syllableCursor % SYLLABLE_COLORS.length]
                syllableCursor += 1
                return (
                  <span
                    key={`${groupIndex}-${syllableCursor}`}
                    style={{ color, fontSize: 'clamp(30px, 9vw, 48px)', lineHeight: 1.15 }}
                    className="study-syllable font-extrabold tracking-wide"
                  >
                    {syllable}
                  </span>
                )
              })}
            </span>
          ))}
        </div>

        {word.phonetic && (
          <p className="mt-2 text-sm font-bold text-[var(--color-ink-soft)]">{word.phonetic}</p>
        )}

        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={() => void play(word)}
            disabled={speaking}
            className="btn-soft h-11 rounded-full px-5 text-sm"
          >
            {speaking ? '🔊 播放中…' : '🔊 听发音'}
          </button>
        </div>
        <p className="study-tip mt-2 text-[11px] text-[var(--color-ink-soft)]">不同颜色代表不同的音节</p>
      </section>

      <div className="study-footer flex gap-3">
        <button
          type="button"
          onClick={prev}
          disabled={index === 0}
          className="btn-soft h-14 flex-1 disabled:opacity-40"
        >
          上一个
        </button>
        <button type="button" onClick={next} className="btn-primary h-14 flex-[2]">
          {index >= words.length - 1 ? doneLabel : '下一个单词 →'}
        </button>
      </div>
    </PageShell>
  )
}
