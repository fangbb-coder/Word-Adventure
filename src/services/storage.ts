import type { GameData, WordProgress } from '../types'

export const SCHEMA_VERSION = 1
const STORAGE_KEY = 'word-adventure:data'

export function todayString(date = new Date()): string {
  const year = date.getFullYear()
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function createDefaultData(): GameData {
  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: '',
    nickname: '小冒险家',
    level: 1,
    xp: 0,
    coins: 0,
    inventory: {},
    totalFeeds: 0,
    streak: 0,
    lastStudyDate: '',
    pet: {
      name: '小狐狸',
      level: 1,
      xp: 0,
      fullness: 80,
      lastFedAt: '',
    },
    levelClears: {},
    wordProgress: {},
    wrongBook: [],
    dailyTask: {
      date: todayString(),
      clearedLevels: 0,
      claimed: false,
      earnedPoints: 0,
    },
    claimedSessions: [],
    customBooks: [],
    settings: {
      pin: '1234',
      sound: true,
      reduceMotion: false,
      startUnit: 1,
      autoSpeak: true,
    },
    lastResult: null,
  }
}

/** 跨版本读取：缺字段用默认值补齐，避免旧数据导致页面崩溃 */
export function normalizeData(raw: unknown): GameData {
  const base = createDefaultData()
  if (!raw || typeof raw !== 'object') return base
  const source = raw as Partial<GameData>
  const merged: GameData = {
    ...base,
    ...source,
    pet: { ...base.pet, ...(source.pet ?? {}) },
    dailyTask: { ...base.dailyTask, ...(source.dailyTask ?? {}) },
    settings: { ...base.settings, ...(source.settings ?? {}) },
    levelClears: source.levelClears ?? {},
    wordProgress: source.wordProgress ?? {},
    wrongBook: Array.isArray(source.wrongBook) ? source.wrongBook : [],
    claimedSessions: Array.isArray(source.claimedSessions) ? source.claimedSessions : [],
    customBooks: Array.isArray(source.customBooks) ? source.customBooks : [],
    inventory: normalizeInventory(source.inventory),
    totalFeeds:
      typeof source.totalFeeds === 'number' && Number.isFinite(source.totalFeeds)
        ? Math.max(0, Math.floor(source.totalFeeds))
        : 0,
    schemaVersion: SCHEMA_VERSION,
  }
  // 每日任务跨天重置（含当日金币）
  if (merged.dailyTask.date !== todayString()) {
    merged.dailyTask = { date: todayString(), clearedLevels: 0, claimed: false, earnedPoints: 0 }
  }
  return merged
}

/** 库存只保留非负整数，兼容旧数据缺失或字段异常 */
function normalizeInventory(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {}
  const result: Record<string, number> = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      result[key] = Math.floor(value)
    }
  }
  return result
}

export function loadData(): GameData {
  if (typeof window === 'undefined') return createDefaultData()
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return createDefaultData()
    return normalizeData(JSON.parse(raw))
  } catch {
    return createDefaultData()
  }
}

export function saveData(data: GameData): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  } catch (error) {
    // 存储空间已满或被禁用时不影响本次学习
    console.warn('保存学习数据失败', error)
  }
}

export function clearData(): void {
  if (typeof window === 'undefined') return
  window.localStorage.removeItem(STORAGE_KEY)
}

/** 学习进度里 nextReviewAt 已到期（或从未设置） */
export function isDue(progress: WordProgress | undefined, now = new Date()): boolean {
  if (!progress) return true
  if (!progress.nextReviewAt) return true
  return new Date(progress.nextReviewAt).getTime() <= now.getTime()
}
