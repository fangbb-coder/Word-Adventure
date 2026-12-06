/**
 * 关卡结算口径（奖励、星级、经验都按这一份统计算）：
 * - 意思题和拼写题都算，但一个词只计一次；
 * - 拼写错误重试不重复计（同一题重试几次都只算一次）；
 * - 错词回炉不重复计，回炉把词答对只把这个词从「错」改成「对」。
 *
 * 因此一个词是否算对 = 意思题答对过 且 拼写题答对过，
 * 无论它在练习里被考了几次。
 */

export interface WordOutcome {
  /** 意思题答对过 */
  meaningCorrect: boolean
  /** 拼写题答对过（重试后改对也算） */
  spellCorrect: boolean
}

export type OutcomeMap = Map<string, WordOutcome>

export interface LevelStats {
  /** 本次算对的词数 */
  correct: number
  /** 本次练习的词数（去重后的总题量） */
  total: number
}

export function createOutcomes(): OutcomeMap {
  return new Map()
}

function ensure(outcomes: OutcomeMap, wordId: string): WordOutcome {
  const current = outcomes.get(wordId)
  if (current) return current
  const created: WordOutcome = { meaningCorrect: false, spellCorrect: false }
  outcomes.set(wordId, created)
  return created
}

/** 记录一轮意思题：答对过的词标记为意思题答对，答错的保持原状 */
export function applyMeaning(
  outcomes: OutcomeMap,
  wordIds: readonly string[],
  wrongIds: readonly string[],
): void {
  const wrong = new Set(wrongIds)
  for (const id of wordIds) {
    const outcome = ensure(outcomes, id)
    if (!wrong.has(id)) outcome.meaningCorrect = true
  }
}

/** 记录一轮拼写：finalFailedIds 是最终没拼出来的词（重试后改对的不算失败） */
export function applySpell(
  outcomes: OutcomeMap,
  wordIds: readonly string[],
  finalFailedIds: readonly string[],
): void {
  const failed = new Set(finalFailedIds)
  for (const id of wordIds) {
    const outcome = ensure(outcomes, id)
    if (!failed.has(id)) outcome.spellCorrect = true
  }
}

/** 这个词是否已经算掌握（意思题与拼写题都答对过） */
export function isWordMastered(outcomes: OutcomeMap, wordId: string): boolean {
  const outcome = outcomes.get(wordId)
  return Boolean(outcome && outcome.meaningCorrect && outcome.spellCorrect)
}

/** 结算统计：每个词只计一次 */
export function summarize(outcomes: OutcomeMap, wordIds: readonly string[]): LevelStats {
  let correct = 0
  for (const id of wordIds) {
    if (isWordMastered(outcomes, id)) correct += 1
  }
  return { correct, total: wordIds.length }
}
