import type { WordProgress } from '../types'

/**
 * 复习口径（首页、家长中心、单词图鉴、闯关计划共用同一套判断）：
 * 1. 按艾宾浩斯记忆曲线的到期时间：nextReviewAt 到点才算到期；
 * 2. 只涉及答错过的词：从来没答错过的词不进复习队列。
 *
 * 这两个条件同时成立才算「今天该复习」，因此各界面显示的数字与实际安排一致。
 */

/** 到期时间解析：空值或非法值按「已到期」处理 */
function dueTime(progress: WordProgress | undefined): number {
  if (!progress) return Number.NEGATIVE_INFINITY
  if (!progress.nextReviewAt) return Number.NEGATIVE_INFINITY
  const parsed = Date.parse(progress.nextReviewAt)
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY
}

/** 是否到期：从未学过的词不算到期 */
export function isDue(progress: WordProgress | undefined, now: Date = new Date()): boolean {
  if (!progress) return false
  return dueTime(progress) <= now.getTime()
}

/** 是否是复习词：到期 且 曾经答错过 */
export function isReviewTarget(progress: WordProgress | undefined, now: Date = new Date()): boolean {
  if (!progress) return false
  if ((progress.incorrectCount ?? 0) <= 0) return false
  return isDue(progress, now)
}

/** 统计到期且答错过的词数（首页「今日待复习」） */
export function countReviewTargets<T extends { id: string }>(
  words: readonly T[],
  progress: Record<string, WordProgress>,
  now: Date = new Date(),
): number {
  return words.filter((word) => isReviewTarget(progress[word.id], now)).length
}

/** 复习词排序：到期时间早的在前，同样到期时错得多的在前 */
export function sortByReviewUrgency<T extends { id: string }>(
  words: readonly T[],
  progress: Record<string, WordProgress>,
): T[] {
  return [...words].sort((a, b) => {
    const pa = progress[a.id]
    const pb = progress[b.id]
    // 两个都没有到期时间时 dueTime 都是 -Infinity，相减得到 NaN，
    // 直接比较大小才能落到「错得多的在前」这一档。
    const dueA = dueTime(pa)
    const dueB = dueTime(pb)
    if (dueA !== dueB) return dueA < dueB ? -1 : 1
    return (pb?.incorrectCount ?? 0) - (pa?.incorrectCount ?? 0)
  })
}
