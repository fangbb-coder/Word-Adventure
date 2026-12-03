import type { WordProgress } from '../types'

/** 连续答对 1/2/3/4/5+ 次后的复习间隔（天） */
export const REVIEW_INTERVALS = [1, 3, 7, 14, 30] as const

export function emptyProgress(wordId: string, now = new Date()): WordProgress {
  return {
    wordId,
    correctCount: 0,
    incorrectCount: 0,
    lastPracticedAt: now.toISOString(),
    nextReviewAt: '',
    consecutiveCorrect: 0,
    masteryLevel: 0,
  }
}

function addDays(now: Date, days: number): string {
  const next = new Date(now.getTime())
  next.setDate(next.getDate() + days)
  return next.toISOString()
}

/**
 * 答对后的进度：
 * 连续答对 1 次 → 1 天后复习；2 次 → 3 天；3 次 → 7 天；4 次 → 14 天；5 次及以上 → 30 天。
 */
export function nextAfterCorrect(
  wordId: string,
  previous: WordProgress | undefined,
  now = new Date(),
): WordProgress {
  // wordId 必须由调用方传入：首次学习时没有 previous，
  // 若沿用 previous?.wordId 会退化成空串，导致"高频错词"查不到词条。
  const base = previous ? { ...previous, wordId } : emptyProgress(wordId, now)
  const consecutive = base.consecutiveCorrect + 1
  const intervalIndex = Math.min(consecutive - 1, REVIEW_INTERVALS.length - 1)
  const interval = REVIEW_INTERVALS[intervalIndex]
  return {
    ...base,
    correctCount: base.correctCount + 1,
    consecutiveCorrect: consecutive,
    masteryLevel: Math.min(4, intervalIndex + 1),
    lastPracticedAt: now.toISOString(),
    nextReviewAt: addDays(now, interval),
  }
}

/**
 * 答错后的进度：连续答对清零，掌握度回退一级，10 分钟后可再次复习，并进入错词本。
 */
export function nextAfterIncorrect(
  wordId: string,
  previous: WordProgress | undefined,
  now = new Date(),
): WordProgress {
  const base = previous ? { ...previous, wordId } : emptyProgress(wordId, now)
  const retry = new Date(now.getTime() + 10 * 60 * 1000)
  return {
    ...base,
    incorrectCount: base.incorrectCount + 1,
    consecutiveCorrect: 0,
    masteryLevel: Math.max(0, base.masteryLevel - 1),
    lastPracticedAt: now.toISOString(),
    nextReviewAt: retry.toISOString(),
  }
}

/**
 * 生成一次学习的词序：到期的旧词优先，再补本关新词；最后按掌握度升序微调。
 */
export function orderForPractice<T extends { id: string }>(
  words: T[],
  progress: Record<string, WordProgress>,
  now = new Date(),
): T[] {
  const ranked = [...words].sort((a, b) => {
    const pa = progress[a.id]
    const pb = progress[b.id]
    const dueA = pa?.nextReviewAt ? new Date(pa.nextReviewAt).getTime() <= now.getTime() : true
    const dueB = pb?.nextReviewAt ? new Date(pb.nextReviewAt).getTime() <= now.getTime() : true
    if (dueA !== dueB) return dueA ? -1 : 1
    return (pa?.masteryLevel ?? 0) - (pb?.masteryLevel ?? 0)
  })
  return ranked
}

/** 今日需要复习的词数（跨所有关卡） */
export function dueCount(
  levelWords: { id: string }[],
  progress: Record<string, WordProgress>,
  now = new Date(),
): number {
  return levelWords.filter((word) => {
    const item = progress[word.id]
    // 从未学过的词不算「到期复习」
    if (!item) return false
    return !item.nextReviewAt || new Date(item.nextReviewAt).getTime() <= now.getTime()
  }).length
}
