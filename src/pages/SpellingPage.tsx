import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import MeaningRound, { type MeaningRoundResult } from '../components/MeaningRound'
import SpellRound, { type SpellRoundResult } from '../components/SpellRound'
import StudyRound from '../components/StudyRound'
import DragSpellRound from '../components/DragSpellRound'
import {
  applyMeaning,
  applySpell,
  createOutcomes,
  isWordMastered,
  summarize,
} from '../services/levelStats'
import { buildSessionPlan, isLevelCompleted } from '../services/session'
import { preloadWords } from '../services/speech'
import { isLevelUnlocked, orderedLevels } from '../utils/course'
import { useGame } from '../store/gameStore'
import { useTextbook } from '../store/textbookStore'
import type { LevelDef, WordEntry } from '../types'

type Phase = 'study' | 'drag' | 'meaning' | 'spell' | 'restudy' | 'remeaning' | 'respell'

export default function SpellingPage() {
  const { levelId } = useParams()
  // key 确保切换关卡时重新生成学习计划
  return <PlaySession key={levelId ?? 'none'} levelId={levelId} />
}

function PlaySession({ levelId }: { levelId?: string }) {
  const navigate = useNavigate()
  const game = useGame()
  const textbook = useTextbook((state) => state.textbook)

  const isCustom = Boolean(levelId?.startsWith('book-'))
  const level: LevelDef | undefined = isCustom
    ? undefined
    : textbook.levels.find((item) => item.id === Number(levelId))
  const customBook = isCustom ? game.customBooks.find((book) => book.id === levelId) : undefined

  // 路由级保护：直接输入 #/play/<关卡> 也要按地图同一套解锁规则判断，
  // 否则锁着的关卡可以绕过地图按钮直接开练。
  const locked = Boolean(
    level &&
      !isLevelUnlocked(level.id, game, textbook.levels, textbook.units.length),
  )
  const previousLevel = (() => {
    if (!level || !locked) return null
    const ordered = orderedLevels(
      game.settings.startUnit,
      textbook.levels,
      textbook.units.length,
    )
    const index = ordered.findIndex((item) => item.id === level.id)
    return index > 0 ? ordered[index - 1] : null
  })()

  // 进入关卡时生成一次：4 个新词 + 4 个前面关卡的复习词
  const [plan] = useState(() => (level ? buildSessionPlan(level.id, game, textbook.words) : null))
  const [wrongWords, setWrongWords] = useState<WordEntry[]>([])
  const [phase, setPhase] = useState<Phase>('study')
  // 本场练习每个词的结果（意思题/拼写题各一项，最终只算一次）
  const outcomesRef = useRef(createOutcomes())
  // 意思选择阶段选错的词：也要进入错词回炉，否则一次都不会重练
  const meaningWrongRef = useRef<string[]>([])
  // 本场练习的结算 ID：同一场内重复结算只发一次奖
  const [sessionId] = useState(
    () => `L${levelId ?? 'x'}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
  )

  // 进入关卡即预热本组 8 个单词的发音 + 图片，播放与显示都不再等待网络
  useEffect(() => {
    if (!plan || locked) return
    preloadWords(
      plan.words.map((word) => word.id),
      new Map(
        plan.words
          .filter((word) => Boolean(word.audio))
          .map((word) => [word.id, word.audio as string]),
      ),
    )
    for (const word of plan.words) {
      if (!word.image) continue
      // 图片只声明、不插入 DOM：浏览器下载后进入 HTTP 缓存，后续 <img> 直接命中
      const image = new Image()
      image.src = word.image
    }
  }, [plan, locked])

  function exit() {
    navigate(-1)
  }

  if (isCustom) {
    const words: WordEntry[] = (customBook?.words ?? []).map((item) => ({
      id: item.id,
      word: item.word,
      meaning: item.meaning,
      phonetic: item.phonetic ?? '',
      unit: 0,
      levelId: 0,
      category: '自定义',
      emoji: '✏️',
      difficulty: 2,
    }))
    return (
      <SpellRound
        words={words}
        title={customBook?.name ?? '自定义练习'}
        subtitle={`${words.length} 个单词`}
        onFinish={() => navigate('/words', { replace: true })}
        onExit={exit}
      />
    )
  }

  if (level && locked) {
    return (
      <div className="min-h-screen px-4 py-10">
        <div className="card mx-auto max-w-xl px-6 py-10 text-center">
          <p className="text-lg font-bold">这一关还没有解锁</p>
          <p className="mt-2 text-sm text-[var(--color-ink-soft)]">
            {previousLevel
              ? `先通过「${previousLevel.title}」就能解锁这一关。`
              : '请从冒险地图按顺序开始练习。'}
          </p>
          <button type="button" onClick={() => navigate('/map')} className="btn-primary mt-4 h-12 w-full">
            返回地图
          </button>
        </div>
      </div>
    )
  }

  if (!level || !plan || plan.words.length === 0) {
    return (
      <div className="min-h-screen px-4 py-10">
        <div className="card mx-auto max-w-xl px-6 py-10 text-center">
          <p className="text-lg font-bold">没有找到要练习的单词</p>
          <button type="button" onClick={() => navigate('/map')} className="btn-primary mt-4 h-12 w-full">
            返回地图
          </button>
        </div>
      </div>
    )
  }

  // 题量构成：到期复习词 + 新词 + 巩固词（巩固词只是补足题量，不计入复习）
  const subtitle = [
    `${plan.newWords.length} 个新词`,
    `${plan.reviewWords.length} 个到期复习`,
    ...(plan.extraWords.length > 0 ? [`${plan.extraWords.length} 个巩固`] : []),
  ].join(' · ')

  const currentLevel: LevelDef = level
  const currentPlan = plan

  /**
   * 记录学习进度：一个词只记一次，意思题与拼写题都答对过才算掌握。
   * 错误重试、错词回炉都不会让同一个词被记两遍。
   */
  function recordProgress(words: WordEntry[]) {
    for (const word of words) {
      game.recordAnswer(word.id, isWordMastered(outcomesRef.current, word.id))
    }
  }

  function finishSession() {
    const state = useGame.getState()
    const cleared = isLevelCompleted(currentLevel.id, state, textbook.words)
    // 结算口径：每个词只算一次，意思题和拼写题都答对才算这个词对
    const stats = summarize(outcomesRef.current, currentPlan.words.map((word) => word.id))
    state.completeLevel(
      currentLevel.id,
      stats.correct,
      stats.total,
      cleared,
      sessionId,
    )
    navigate('/result', { replace: true })
  }

  function handleMeaningFinish(result: MeaningRoundResult) {
    // 学完词 → 选意思 → 拼写；错词回炉同样先选意思再重拼
    const ids = phase === 'meaning' ? currentPlan.words.map((word) => word.id) : wrongWords.map((word) => word.id)
    applyMeaning(outcomesRef.current, ids, result.wrongIds)
    if (phase === 'meaning') {
      // 意思选错的词同样进错词本，这里一并记下来用于回炉
      meaningWrongRef.current = [...new Set([...meaningWrongRef.current, ...result.wrongIds])]
      setPhase('spell')
      return
    }
    setPhase('respell')
  }

  function handleSpellFinish(result: SpellRoundResult) {
    const ids = phase === 'spell' ? currentPlan.words.map((word) => word.id) : wrongWords.map((word) => word.id)
    applySpell(outcomesRef.current, ids, result.failedIds)

    if (phase === 'spell') {
      // 拼错的词 + 意思选错的词，一起回炉重练
      const wrongIds = new Set([...meaningWrongRef.current, ...result.wrongIds])
      const wrong = currentPlan.words.filter((word) => wrongIds.has(word.id))
      if (wrong.length > 0) {
        // 错词回炉：先再学一遍，再重拼一次（最多两轮）
        setWrongWords(wrong)
        setPhase('restudy')
        // 首轮就过关的词现在就能记进度；回炉的词等回炉结束再记
        recordProgress(currentPlan.words.filter((word) => !wrongIds.has(word.id)))
        return
      }
      recordProgress(currentPlan.words)
      finishSession()
      return
    }

    // 回炉结束：按回炉后的最终结果记进度
    recordProgress(wrongWords)
    finishSession()
  }

  if (phase === 'study') {
    return (
      <StudyRound
        words={plan.words}
        title={level.title}
        subtitle={subtitle}
        doneLabel="拼一拼"
        onDone={() => setPhase('drag')}
        onExit={exit}
      />
    )
  }

  if (phase === 'drag') {
    // 新学单词先做一轮拖拽拼写，熟悉拼写后再进入选意思与键盘拼写
    const dragWords = plan.newWords.length > 0 ? plan.newWords : plan.words
    return (
      <DragSpellRound
        words={dragWords}
        title={`${level.title} · 拼一拼`}
        subtitle={`${dragWords.length} 个新词`}
        onDone={() => setPhase('meaning')}
        onExit={exit}
      />
    )
  }

  if (phase === 'meaning') {
    return (
      <MeaningRound
        words={plan.words}
        title={level.title}
        subtitle={`${plan.words.length} 个单词 · 选出正确的汉语意思`}
        recordProgress={false}
        onFinish={handleMeaningFinish}
        onExit={exit}
      />
    )
  }

  if (phase === 'spell') {
    return (
      <SpellRound
        words={plan.words}
        title={level.title}
        subtitle={subtitle}
        recordProgress={false}
        onFinish={handleSpellFinish}
        onExit={exit}
      />
    )
  }

  if (phase === 'restudy') {
    return (
      <StudyRound
        words={wrongWords}
        title={`${level.title} · 错词回炉`}
        subtitle={`${wrongWords.length} 个错过的单词`}
        doneLabel="选意思"
        onDone={() => setPhase('remeaning')}
        onExit={exit}
      />
    )
  }

  if (phase === 'remeaning') {
    return (
      <MeaningRound
        words={wrongWords}
        title={`${level.title} · 错词选意思`}
        subtitle={`${wrongWords.length} 个错过的单词`}
        recordProgress={false}
        onFinish={handleMeaningFinish}
        onExit={exit}
      />
    )
  }

  return (
    <SpellRound
      words={wrongWords}
      title={`${level.title} · 错词重拼`}
      subtitle={`${wrongWords.length} 个错过的单词`}
      recordProgress={false}
      onFinish={handleSpellFinish}
      onExit={exit}
    />
  )
}
