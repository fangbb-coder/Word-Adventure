import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import MeaningRound, { type MeaningRoundResult } from '../components/MeaningRound'
import SpellRound, { type SpellRoundResult } from '../components/SpellRound'
import StudyRound from '../components/StudyRound'
import { buildSessionPlan, isLevelCompleted } from '../services/session'
import { preloadWords } from '../services/speech'
import { useGame } from '../store/gameStore'
import { useTextbook } from '../store/textbookStore'
import type { LevelDef, WordEntry } from '../types'

type Phase = 'study' | 'meaning' | 'spell' | 'restudy' | 'remeaning' | 'respell'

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

  // 进入关卡时生成一次：4 个新词 + 4 个前面关卡的复习词
  const [plan] = useState(() => (level ? buildSessionPlan(level.id, game, textbook.words) : null))
  const [wrongWords, setWrongWords] = useState<WordEntry[]>([])
  const [phase, setPhase] = useState<Phase>('study')
  const statsRef = useRef({ correct: 0, total: 0 })
  // 意思选择阶段选错的词：也要进入错词回炉，否则一次都不会重练
  const meaningWrongRef = useRef<string[]>([])
  // 本场练习的结算 ID：同一场内重复结算只发一次奖
  const [sessionId] = useState(
    () => `L${levelId ?? 'x'}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
  )

  // 进入关卡即预热本组 8 个单词的发音 + 图片，播放与显示都不再等待网络
  useEffect(() => {
    if (!plan) return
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
  }, [plan])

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

  const subtitle =
    plan.newWords.length > 0
      ? `${plan.newWords.length} 个新词 · ${plan.reviewWords.length} 个复习`
      : '复习本关与前面关卡的单词'

  const currentLevel: LevelDef = level
  const currentPlan = plan

  function finishSession() {
    const state = useGame.getState()
    const cleared = isLevelCompleted(currentLevel.id, state, textbook.words)
    state.completeLevel(
      currentLevel.id,
      statsRef.current.correct,
      statsRef.current.total,
      cleared,
      sessionId,
    )
    navigate('/result', { replace: true })
  }

  function handleMeaningFinish(result: MeaningRoundResult) {
    statsRef.current.correct += result.correct
    statsRef.current.total += result.total
    // 学完词 → 选意思 → 拼写；错词回炉同样先选意思再重拼
    if (phase === 'meaning') {
      // 意思选错的词同样进错词本，这里一并记下来用于回炉
      meaningWrongRef.current = [...new Set([...meaningWrongRef.current, ...result.wrongIds])]
      setPhase('spell')
      return
    }
    setPhase('respell')
  }

  function handleSpellFinish(result: SpellRoundResult) {
    statsRef.current.correct += result.correct
    statsRef.current.total += result.total

    if (phase === 'spell') {
      // 拼错的词 + 意思选错的词，一起回炉重练
      const wrongIds = new Set([...meaningWrongRef.current, ...result.wrongIds])
      const wrong = currentPlan.words.filter((word) => wrongIds.has(word.id))
      if (wrong.length > 0) {
        // 错词回炉：先再学一遍，再重拼一次（最多两轮）
        setWrongWords(wrong)
        setPhase('restudy')
      } else {
        finishSession()
      }
      return
    }

    finishSession()
  }

  if (phase === 'study') {
    return (
      <StudyRound
        words={plan.words}
        title={level.title}
        subtitle={subtitle}
        doneLabel="选意思"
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
      onFinish={handleSpellFinish}
      onExit={exit}
    />
  )
}
