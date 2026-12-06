import type { GameData, WordEntry } from '../types'
import { orderForPractice } from './learning'
import { isReviewTarget, sortByReviewUrgency } from './review'

/** 每次学习 8 个单词：到期复习词优先，其余名额给新词 */
export const SESSION_SIZE = 8
export const REVIEW_PER_SESSION = 4

export interface SessionPlan {
  /** 本次学习的单词，顺序即学习与拼写顺序 */
  words: WordEntry[]
  /** 新词：本关还没学过的 */
  newWords: WordEntry[]
  /** 到期复习词：按记忆曲线到期且曾经答错过 */
  reviewWords: WordEntry[]
  /** 巩固词：学过但没到期（或没错过），只用来补足题量 */
  extraWords: WordEntry[]
}


/**
 * 生成一次闯关的学习计划。
 * - 复习词：前面关卡里「按记忆曲线到期且答错过」的词，最多 4 个，
 *   到期越早、错得越多的先选；首页与家长中心的「今日待复习」用的是同一口径；
 * - 新词：本关尚未学过的词，占用剩余名额；
 * - 巩固词：学过但没到期（或没错过）的词，只在名额有剩余时补进来，不计入复习数。
 *
 * 到期复习词不足时不会被没到期的词顶替，宁可多学新词，保证复习数与界面显示一致。
 */
export function buildSessionPlan(
  levelId: number,
  data: Pick<GameData, 'wordProgress'>,
  words: readonly WordEntry[],
  now: Date = new Date(),
): SessionPlan {
  const levelWords = words.filter((word) => word.levelId === levelId)
  const learned = (id: string) => Boolean(data.wordProgress[id])

  const newPool = levelWords.filter((word) => !learned(word.id))

  // 复习池：前面关卡里到期且答错过的词
  const previousLearned = words.filter((word) => word.levelId < levelId && learned(word.id))
  const reviewPool = sortByReviewUrgency(
    previousLearned.filter((word) => isReviewTarget(data.wordProgress[word.id], now)),
    data.wordProgress,
  )
  const reviewWords = reviewPool.slice(0, REVIEW_PER_SESSION)

  const picked: WordEntry[] = []
  const push = (word: WordEntry) => {
    if (picked.length >= SESSION_SIZE) return
    if (picked.some((item) => item.id === word.id)) return
    picked.push(word)
  }

  // 到期复习词优先占位，保证该复习的一定被安排到；随后是新词
  reviewWords.forEach(push)
  newPool.forEach(push)

  // 名额还有剩余：用学过的词补齐（巩固，不计入复习数）
  const reviewSet = new Set(reviewWords.map((word) => word.id))
  orderForPractice(
    previousLearned.filter((word) => !reviewSet.has(word.id)),
    data.wordProgress,
    now,
  ).forEach(push)
  orderForPractice(
    levelWords.filter((word) => learned(word.id)),
    data.wordProgress,
    now,
  ).forEach(push)

  const newSet = new Set(newPool.map((word) => word.id))
  return {
    words: picked,
    newWords: picked.filter((word) => newSet.has(word.id)),
    reviewWords: picked.filter((word) => reviewSet.has(word.id)),
    extraWords: picked.filter((word) => !newSet.has(word.id) && !reviewSet.has(word.id)),
  }
}

/** 本关所有单词是否都已接触过（学过或本轮拼过），用于判断能否通关 */
export function isLevelCompleted(
  levelId: number,
  data: Pick<GameData, 'wordProgress'>,
  words: readonly WordEntry[],
): boolean {
  return words
    .filter((word) => word.levelId === levelId)
    .every((word) => Boolean(data.wordProgress[word.id]))
}
