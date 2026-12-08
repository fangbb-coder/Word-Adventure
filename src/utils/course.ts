import type { GameData, LevelDef, WordEntry } from '../types'

/**
 * 单元学习顺序：从 startUnit 开始，到最后一单元后轮回到第一单元。
 * unitCount 由教材决定（不同教材单元数不同，3-20 不等）。
 */
export function orderedUnits(startUnit: number, unitCount: number): number[] {
  const total = Math.max(1, Math.floor(unitCount) || 1)
  const start = Math.min(total, Math.max(1, Math.round(startUnit || 1)))
  return Array.from({ length: total }, (_, index) => ((start - 1 + index) % total) + 1)
}

/** 按起始单元轮换后的关卡顺序 */
export function orderedLevels(
  startUnit: number,
  levels: LevelDef[],
  unitCount: number,
): LevelDef[] {
  return orderedUnits(startUnit, unitCount).flatMap((unit) =>
    levels.filter((level) => level.unit === unit),
  )
}

type UnlockData = Pick<GameData, 'levelClears' | 'settings'>

/** 按轮换顺序解锁：起始单元第一关默认开放，其余需通过顺序中的前一关 */
export function isLevelUnlocked(
  levelId: number,
  data: UnlockData,
  levels: LevelDef[],
  unitCount: number,
): boolean {
  const ordered = orderedLevels(data.settings.startUnit, levels, unitCount)
  const index = ordered.findIndex((level) => level.id === levelId)
  // 未知关卡不能算已解锁：否则拼错 id 或传入已下线的关卡都会直接放行
  if (index < 0) return false
  if (index === 0) return true
  return Boolean(data.levelClears[String(ordered[index - 1].id)])
}

/**
 * 首页"开始冒险"目标：轮换顺序中第一个未通关的关卡；全部通关则回到起点。
 * 全部关卡通关时回到顺序里的第一关（通常是起始单元第一关）。
 */
export function nextLevelToPlay(
  data: UnlockData,
  levels: LevelDef[],
  unitCount: number,
): LevelDef | null {
  const ordered = orderedLevels(data.settings.startUnit, levels, unitCount)
  // 教材数据异常（无 levels）时返回 null，由页面降级为空状态，不在渲染期抛异常
  if (ordered.length === 0) return null
  return ordered.find((level) => !data.levelClears[String(level.id)]) ?? ordered[0]
}

/** 结算页"下一关"：轮换顺序中的下一关，最后一关返回 null */
export function nextLevelAfter(
  levelId: number,
  startUnit: number,
  levels: LevelDef[],
  unitCount: number,
): LevelDef | null {
  const ordered = orderedLevels(startUnit, levels, unitCount)
  const index = ordered.findIndex((level) => level.id === levelId)
  if (index < 0 || index >= ordered.length - 1) return null
  return ordered[index + 1]
}

/**
 * 一次闯关的单词：本关全部单词 + 错词本中不属于本关的词。
 * 错词在下一次闯关时自动追加，练熟后由掌握度提升移出错词本。
 */
export function wordsForLevelWithWrong(
  levelId: number,
  wrongBook: readonly string[],
  words: readonly WordEntry[],
): WordEntry[] {
  const base = words.filter((word) => word.levelId === levelId)
  const covered = new Set(base.map((word) => word.id))
  const extra: WordEntry[] = []
  for (const id of wrongBook) {
    if (covered.has(id)) continue
    const word = words.find((entry) => entry.id === id)
    if (!word) continue
    covered.add(id)
    extra.push(word)
  }
  return [...base, ...extra]
}
