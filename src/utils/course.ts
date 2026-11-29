import { LEVELS, WORDS, wordsOfLevel } from '../data/words'
import type { GameData, LevelDef, WordEntry } from '../types'

/** 单元学习顺序：从 startUnit 开始，6 之后轮回到 1 */
export function orderedUnits(startUnit: number): number[] {
  const start = Math.min(6, Math.max(1, Math.round(startUnit || 1)))
  return Array.from({ length: 6 }, (_, index) => ((start - 1 + index) % 6) + 1)
}

/** 按起始单元轮换后的关卡顺序 */
export function orderedLevels(startUnit: number): LevelDef[] {
  return orderedUnits(startUnit).flatMap((unit) => LEVELS.filter((level) => level.unit === unit))
}

type UnlockData = Pick<GameData, 'levelClears' | 'settings'>

/** 按轮换顺序解锁：起始单元第一关默认开放，其余需通过顺序中的前一关 */
export function isLevelUnlocked(levelId: number, data: UnlockData): boolean {
  const ordered = orderedLevels(data.settings.startUnit)
  const index = ordered.findIndex((level) => level.id === levelId)
  if (index <= 0) return true
  return Boolean(data.levelClears[String(ordered[index - 1].id)])
}

/** 首页"开始冒险"目标：轮换顺序中第一个未通关的关卡；全部通关则回到起点 */
export function nextLevelToPlay(data: UnlockData): LevelDef {
  const ordered = orderedLevels(data.settings.startUnit)
  return ordered.find((level) => !data.levelClears[String(level.id)]) ?? ordered[0]
}

/** 结算页"下一关"：轮换顺序中的下一关，最后一关返回 null */
export function nextLevelAfter(levelId: number, startUnit: number): LevelDef | null {
  const ordered = orderedLevels(startUnit)
  const index = ordered.findIndex((level) => level.id === levelId)
  if (index < 0 || index >= ordered.length - 1) return null
  return ordered[index + 1]
}

/**
 * 一次闯关的单词：本关全部单词 + 错词本中不属于本关的词。
 * 错词在下一次闯关时自动追加，练熟后由掌握度提升移出错词本。
 */
export function wordsForLevelWithWrong(levelId: number, wrongBook: readonly string[]): WordEntry[] {
  const base = wordsOfLevel(levelId)
  const covered = new Set(base.map((word) => word.id))
  const extra: WordEntry[] = []
  for (const id of wrongBook) {
    if (covered.has(id)) continue
    const word = WORDS.find((entry) => entry.id === id)
    if (!word) continue
    covered.add(id)
    extra.push(word)
  }
  return [...base, ...extra]
}
