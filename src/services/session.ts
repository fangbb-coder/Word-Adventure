import { WORDS, wordsOfLevel } from '../data/words'
import type { GameData, WordEntry } from '../types'
import { orderForPractice } from './learning'

/** 每次学习 8 个单词：5 个新词 + 3 个前面关卡的旧词 */
export const SESSION_SIZE = 8
export const NEW_PER_SESSION = 5
export const REVIEW_PER_SESSION = 3

export interface SessionPlan {
  /** 本次学习的单词，顺序即学习与拼写顺序 */
  words: WordEntry[]
  newWords: WordEntry[]
  reviewWords: WordEntry[]
}

/**
 * 生成一次闯关的学习计划。
 * - 新词：本关尚未学过的词，最多 5 个
 * - 旧词：前面关卡已学过的词，按到期/掌握度排序取 3 个
 * - 任一类不足时用另一类补足到 8 个；首关没有旧词时即为 8 个新词
 */
export function buildSessionPlan(
  levelId: number,
  data: Pick<GameData, 'wordProgress'>,
): SessionPlan {
  const levelWords = wordsOfLevel(levelId)
  const learned = (id: string) => Boolean(data.wordProgress[id])

  const newPool = levelWords.filter((word) => !learned(word.id))
  const newWords = newPool.slice(0, NEW_PER_SESSION)

  const previousLearned = WORDS.filter((word) => word.levelId < levelId && learned(word.id))
  const reviewWords = orderForPractice(previousLearned, data.wordProgress)
    .filter((word) => !newWords.some((item) => item.id === word.id))
    .slice(0, REVIEW_PER_SESSION)

  const picked = [...newWords, ...reviewWords]
  const push = (word: WordEntry) => {
    if (picked.length >= SESSION_SIZE) return
    if (picked.some((item) => item.id === word.id)) return
    picked.push(word)
  }

  // 不足 8 个：先用本关剩余新词补，再用前面关卡的旧词补
  newPool.slice(NEW_PER_SESSION).forEach(push)
  orderForPractice(previousLearned, data.wordProgress).forEach(push)
  // 第一关没有前面关卡的词，用本关已学词补足复习量
  orderForPractice(
    levelWords.filter((word) => learned(word.id)),
    data.wordProgress,
  ).forEach(push)

  return { words: picked, newWords, reviewWords }
}

/** 本关所有单词是否都已接触过（学过或本轮拼过），用于判断能否通关 */
export function isLevelCompleted(
  levelId: number,
  data: Pick<GameData, 'wordProgress'>,
): boolean {
  return wordsOfLevel(levelId).every((word) => Boolean(data.wordProgress[word.id]))
}
