import type { WordEntry } from '../types'
import { shuffle } from './spelling'

export interface MeaningOption {
  id: string
  meaning: string
}

export interface MeaningQuestion {
  options: MeaningOption[]
  /** 正确选项的汉语意思 */
  answer: string
}

/**
 * 生成汉语意思选择题的选项（1 个正确答案 + 若干干扰项）。
 * 干扰项优先取同类别、再取同单元的单词，让选项更"相关"、更有区分度；
 * 同时按释义去重，避免出现两个一模一样的选项。
 */
export function buildMeaningOptions(
  word: WordEntry,
  pool: readonly WordEntry[],
  optionCount = 4,
  random: () => number = Math.random,
): MeaningQuestion {
  const total = Math.max(2, Math.min(optionCount, pool.length))
  const seen = new Set<string>([word.meaning])
  const distractors: string[] = []

  const groups = [
    pool.filter((item) => item.id !== word.id && item.category === word.category),
    pool.filter((item) => item.id !== word.id && item.unit === word.unit),
    pool.filter((item) => item.id !== word.id),
  ]

  for (const group of groups) {
    if (distractors.length >= total - 1) break
    for (const item of shuffle(group, random)) {
      if (distractors.length >= total - 1) break
      if (seen.has(item.meaning)) continue
      seen.add(item.meaning)
      distractors.push(item.meaning)
    }
  }

  const options = shuffle(
    [word.meaning, ...distractors].map((meaning) => ({ meaning })),
    random,
  ).map((option, index) => ({ id: `opt-${index}`, ...option }))

  return { options, answer: word.meaning }
}
