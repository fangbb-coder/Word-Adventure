import type { GameData, WordEntry } from '../types'
import { orderForPractice } from './learning'

/** 每次学习 8 个单词：4 个新词 + 4 个前面关卡的复习词 */
export const SESSION_SIZE = 8
export const NEW_PER_SESSION = 4
export const REVIEW_PER_SESSION = 4

export interface SessionPlan {
  /** 本次学习的单词，顺序即学习与拼写顺序 */
  words: WordEntry[]
  newWords: WordEntry[]
  reviewWords: WordEntry[]
}

/** 时间戳解析：无效值按 0 处理，避免 NaN 比较打乱排序 */
function timeOf(iso: string | undefined): number {
  return iso ? Date.parse(iso) || 0 : 0
}

/**
 * 生成一次闯关的学习计划。
 * - 新词：本关尚未学过的词，最多 4 个
 * - 复习词：本关之前学过的词，最多 4 个，错词本中的词优先
 *   （复习时间越早到、错得越多的先选）；错词不足时用做对的补足，
 *   补足的按"最久没复习"排序，多轮闯关尽量覆盖前面所有单词
 * - 任一类不足时用另一类补足到 8 个；首关没有旧词时即为 8 个新词
 */
export function buildSessionPlan(
  levelId: number,
  data: Pick<GameData, 'wordProgress' | 'wrongBook'>,
  words: readonly WordEntry[],
): SessionPlan {
  const levelWords = words.filter((word) => word.levelId === levelId)
  const learned = (id: string) => Boolean(data.wordProgress[id])

  const newPool = levelWords.filter((word) => !learned(word.id))
  const newWords = newPool.slice(0, NEW_PER_SESSION)

  // 复习池：本关之前学过的词
  const previousLearned = words.filter((word) => word.levelId < levelId && learned(word.id))
  const wrongSet = new Set(data.wrongBook)

  // 错词优先：复习时间越早到、错得越多的先复习
  const wrongPool = previousLearned
    .filter((word) => wrongSet.has(word.id))
    .sort((a, b) => {
      const pa = data.wordProgress[a.id]
      const pb = data.wordProgress[b.id]
      const dueDiff = timeOf(pa?.nextReviewAt) - timeOf(pb?.nextReviewAt)
      if (dueDiff !== 0) return dueDiff
      return (pb?.incorrectCount ?? 0) - (pa?.incorrectCount ?? 0)
    })

  // 做对的补足：最久没复习的先来，多轮闯关轮流覆盖前面所有单词
  const correctPool = previousLearned
    .filter((word) => !wrongSet.has(word.id))
    .sort(
      (a, b) =>
        timeOf(data.wordProgress[a.id]?.lastPracticedAt) -
        timeOf(data.wordProgress[b.id]?.lastPracticedAt),
    )

  const reviewWords: WordEntry[] = []
  for (const word of wrongPool) {
    if (reviewWords.length >= REVIEW_PER_SESSION) break
    reviewWords.push(word)
  }
  for (const word of correctPool) {
    if (reviewWords.length >= REVIEW_PER_SESSION) break
    reviewWords.push(word)
  }

  const picked = [...newWords, ...reviewWords]
  const push = (word: WordEntry) => {
    if (picked.length >= SESSION_SIZE) return
    if (picked.some((item) => item.id === word.id)) return
    picked.push(word)
  }

  // 不足 8 个：先用本关剩余新词补，再用前面关卡的旧词补，最后用本关已学词补
  newPool.slice(NEW_PER_SESSION).forEach(push)
  orderForPractice(previousLearned, data.wordProgress).forEach(push)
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
  words: readonly WordEntry[],
): boolean {
  return words
    .filter((word) => word.levelId === levelId)
    .every((word) => Boolean(data.wordProgress[word.id]))
}
