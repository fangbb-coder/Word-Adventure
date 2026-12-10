import type { CustomBook, GameData, LevelClearRecord, Settings, WordProgress } from '../types'
import { levelFromXp } from './reward'

/**
 * 多设备冲突合并（保守档）：
 * - 进度类字段按条目合并，两台设备各自的记录都保留；
 * - 金币、经验、喂养次数这类单调累加的标量取较大值，任一设备挣到的都不会被抹掉；
 * - 其余标量（昵称、库存、宠物、每日任务、教材设置等）以本地为准。
 */

/** 时间戳解析：非法值按 0 处理 */
function timeOf(iso: string | undefined): number {
  if (!iso) return 0
  const parsed = Date.parse(iso)
  return Number.isFinite(parsed) ? parsed : 0
}

/** 按条目合并单词进度：计数取较大值，连对数与时间跟随较新的一方 */
function mergeWordProgress(
  remote: Record<string, WordProgress>,
  local: Record<string, WordProgress>,
): Record<string, WordProgress> {
  const result: Record<string, WordProgress> = { ...remote }
  for (const [id, localItem] of Object.entries(local)) {
    const remoteItem = remote[id]
    if (!remoteItem) {
      result[id] = localItem
      continue
    }
    const newer = timeOf(localItem.lastPracticedAt) >= timeOf(remoteItem.lastPracticedAt)
      ? localItem
      : remoteItem
    result[id] = {
      wordId: id,
      correctCount: Math.max(remoteItem.correctCount, localItem.correctCount),
      incorrectCount: Math.max(remoteItem.incorrectCount, localItem.incorrectCount),
      lastPracticedAt: newer.lastPracticedAt,
      nextReviewAt: newer.nextReviewAt,
      consecutiveCorrect: newer.consecutiveCorrect,
      masteryLevel: newer.masteryLevel,
    }
  }
  return result
}

/** 按条目合并通关记录：星级与最佳正确率取最好的一次 */
function mergeLevelClears(
  remote: Record<string, LevelClearRecord>,
  local: Record<string, LevelClearRecord>,
): Record<string, LevelClearRecord> {
  const result: Record<string, LevelClearRecord> = { ...remote }
  for (const [id, localItem] of Object.entries(local)) {
    const remoteItem = remote[id]
    if (!remoteItem) {
      result[id] = localItem
      continue
    }
    result[id] = {
      stars: Math.max(remoteItem.stars, localItem.stars),
      bestAccuracy: Math.max(remoteItem.bestAccuracy, localItem.bestAccuracy),
      clearedAt: remoteItem.clearedAt > localItem.clearedAt ? remoteItem.clearedAt : localItem.clearedAt,
    }
  }
  return result
}

/** 两个 id 列表取并集，保留本地顺序 */
function mergeIdLists(remote: readonly string[], local: readonly string[], limit: number): string[] {
  const merged = [...local]
  for (const id of remote) {
    if (!merged.includes(id)) merged.push(id)
  }
  return merged.slice(0, limit)
}

/** 家长密码：只有一方设过时以设过的一方为准，避免把家长刚设的密码抹成「未设置」 */
function mergeSettings(remote: Settings, local: Settings): Settings {
  const result: Settings = { ...remote, ...local }
  if (!local.parentPinSet && remote.parentPinSet) {
    result.pin = remote.pin
    result.parentPinSet = true
  }
  return result
}

/** 库存按道具取较大值：两台设备各自获得的食物都保留，取大值避免同一基线重复累加 */
function mergeInventory(
  remote: Record<string, number>,
  local: Record<string, number>,
): Record<string, number> {
  const result: Record<string, number> = { ...remote }
  for (const [id, count] of Object.entries(local)) {
    result[id] = Math.max(result[id] ?? 0, count)
  }
  return result
}

/** 自定义词书按 id 取并集；本地顺序优先，同 id 时保留本地版本 */
function mergeCustomBooks(remote: CustomBook[], local: CustomBook[]): CustomBook[] {
  const localIds = new Set(local.map((book) => book.id))
  return [...local, ...remote.filter((book) => !localIds.has(book.id))].slice(0, 50)
}

/**
 * 合并服务端快照与本地快照。
 * remote 是服务器上更新的一版，local 是本机准备上传的一版。
 */
export function mergeGameData(remote: GameData, local: GameData): GameData {
  const xp = Math.max(remote.xp, local.xp)
  return {
    ...local,
    wordProgress: mergeWordProgress(remote.wordProgress, local.wordProgress),
    levelClears: mergeLevelClears(remote.levelClears, local.levelClears),
    wrongBook: mergeIdLists(remote.wrongBook, local.wrongBook, 500),
    claimedSessions: mergeIdLists(remote.claimedSessions, local.claimedSessions, 200),
    inventory: mergeInventory(remote.inventory, local.inventory),
    customBooks: mergeCustomBooks(remote.customBooks, local.customBooks),
    coins: Math.max(remote.coins, local.coins),
    xp,
    totalFeeds: Math.max(remote.totalFeeds, local.totalFeeds),
    level: levelFromXp(xp),
    settings: mergeSettings(remote.settings, local.settings),
    updatedAt: new Date().toISOString(),
  }
}
