import type { CustomBook, GameData, LevelResult, PetState, SessionUser, Settings, WordProgress } from '../types'

export const SCHEMA_VERSION = 1
/** 多用户改造前的单用户存储键，只迁移给原来的账号，避免被其他账号误继承 */
const LEGACY_STORAGE_KEY = 'word-adventure:data'
const LEGACY_OWNER_USERNAME = 'lebao'
const USER_STORAGE_PREFIX = 'word-adventure:data:'
const SYNC_META_PREFIX = 'word-adventure:sync-meta:'
/** 当前登录用户；未登录时不读写任何学习数据，避免串号 */
let activeUser = ''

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
      fullness: 0,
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
      // 没有默认密码：pin 为空且 parentPinSet=false 表示家长还没设过
      pin: '',
      parentPinSet: false,
      sound: true,
      reduceMotion: false,
      startUnit: 1,
      autoSpeak: true,
    },
    lastResult: null,
  }
}

/* ------------------------------------------------------------------ *
 * 归一化工具：本地数据可能来自旧版本、手工改写的 localStorage 或损坏文件，
 * 一律收敛成服务端能接受的形状，避免服务端 400 导致同步永久失效。
 * ------------------------------------------------------------------ */

/** 只保留有限的非负数字 */
function safeNumber(value: unknown, fallback: number, min = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.max(min, value)
}

/** 普通对象（排除 null 与数组） */
function safeObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

/** 只保留长度合规的字符串数组 */
function safeStringList(value: unknown, maxItems: number, maxLength = 64): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter(
      (item): item is string => typeof item === 'string' && item.length > 0 && item.length <= maxLength,
    )
    .slice(0, maxItems)
}

/** 库存只保留非负整数，兼容旧数据缺失或字段异常 */
function normalizeInventory(raw: unknown): Record<string, number> {
  const result: Record<string, number> = {}
  for (const [key, value] of Object.entries(safeObject(raw))) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      result[key] = Math.min(9999, Math.floor(value))
    }
  }
  // 田鼠已下架换成鸡腿，旧库存折算成鸡腿，避免升级后食物凭空消失
  if (result.vole) {
    result.drumstick = Math.min(9999, (result.drumstick ?? 0) + result.vole)
    delete result.vole
  }
  return result
}

/**
 * 学习进度：词条 id 一律以 map 的 key 为准。
 * 历史数据里新学过的词 wordId 是空串（首次学习时无法从 progress 推导），
 * 这里顺手补齐，"高频错词"等按 wordId 查询的功能因此可以恢复。
 */
function normalizeWordProgress(raw: unknown): Record<string, WordProgress> {
  const source = safeObject(raw)
  const result: Record<string, WordProgress> = {}
  let count = 0
  for (const [key, value] of Object.entries(source)) {
    if (count >= 2000) break
    const item = safeObject(value)
    result[key] = {
      wordId: key,
      correctCount: Math.floor(safeNumber(item.correctCount, 0)),
      incorrectCount: Math.floor(safeNumber(item.incorrectCount, 0)),
      lastPracticedAt: typeof item.lastPracticedAt === 'string' ? item.lastPracticedAt : '',
      nextReviewAt: typeof item.nextReviewAt === 'string' ? item.nextReviewAt : '',
      consecutiveCorrect: Math.floor(safeNumber(item.consecutiveCorrect, 0)),
      masteryLevel: Math.min(4, Math.max(0, Math.floor(safeNumber(item.masteryLevel, 0)))),
    }
    count += 1
  }
  return result
}

/** 通关记录 */
function normalizeLevelClears(raw: unknown): GameData['levelClears'] {
  const source = safeObject(raw)
  const result: GameData['levelClears'] = {}
  let count = 0
  for (const [key, value] of Object.entries(source)) {
    if (count >= 64) break
    const item = safeObject(value)
    result[key] = {
      stars: Math.min(3, Math.max(0, Math.floor(safeNumber(item.stars, 0)))),
      bestAccuracy: Math.min(1, Math.max(0, safeNumber(item.bestAccuracy, 0))),
      clearedAt: typeof item.clearedAt === 'string' ? item.clearedAt : '',
    }
    count += 1
  }
  return result
}

/** 自定义词表 */
function normalizeCustomBooks(raw: unknown): CustomBook[] {
  if (!Array.isArray(raw)) return []
  const result: CustomBook[] = []
  for (const item of raw.slice(0, 50)) {
    const book = safeObject(item)
    if (typeof book.id !== 'string' || book.id.length === 0) continue
    const words = Array.isArray(book.words) ? book.words.slice(0, 500) : []
    result.push({
      id: book.id.slice(0, 64),
      name:
        typeof book.name === 'string' && book.name.trim().length > 0
          ? book.name.slice(0, 30)
          : '我的词表',
      createdAt: typeof book.createdAt === 'string' ? book.createdAt : '',
      words: words.map((entry, index) => {
        const word = safeObject(entry)
        return {
          id:
            typeof word.id === 'string' && word.id.length > 0
              ? word.id.slice(0, 64)
              : `cw-normalized-${index}`,
          word: typeof word.word === 'string' ? word.word.slice(0, 64) : '',
          meaning: typeof word.meaning === 'string' ? word.meaning.slice(0, 120) : '',
          phonetic:
            typeof word.phonetic === 'string' && word.phonetic.length > 0
              ? word.phonetic.slice(0, 120)
              : undefined,
          unit:
            typeof word.unit === 'number' && Number.isFinite(word.unit)
              ? word.unit
              : undefined,
        }
      }),
    })
  }
  return result
}

/** 最近一次成绩：字段不完整时直接丢弃，避免结算页读到半个对象 */
function normalizeLastResult(raw: unknown): LevelResult | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const item = raw as Partial<LevelResult>
  const levelId = typeof item.levelId === 'number' && Number.isFinite(item.levelId) ? item.levelId : null
  const correct = typeof item.correct === 'number' && Number.isFinite(item.correct) ? item.correct : null
  const total = typeof item.total === 'number' && Number.isFinite(item.total) ? item.total : null
  if (levelId === null || correct === null || total === null) return null
  const breakdown = safeObject(item.breakdown)
  const hasBreakdown = Object.keys(breakdown).length > 0
  return {
    levelId,
    stars: Math.min(3, Math.max(0, Math.floor(safeNumber(item.stars, 1)))),
    correct,
    total,
    coins: Math.floor(safeNumber(item.coins, 0)),
    xp: Math.floor(safeNumber(item.xp, 0)),
    sessionId: typeof item.sessionId === 'string' ? item.sessionId.slice(0, 64) : '',
    breakdown: hasBreakdown
      ? {
          base: Math.floor(safeNumber(breakdown.base, 0)),
          perfect: Math.floor(safeNumber(breakdown.perfect, 0)),
          streakBonus: Math.floor(safeNumber(breakdown.streakBonus, 0)),
          doubled: breakdown.doubled === true,
          halved: breakdown.halved === true,
          capped: breakdown.capped === true,
        }
      : undefined,
  }
}

/** 家长设置：类型不合规时回落到默认值，保证服务端校验能通过 */
function normalizeSettings(raw: unknown): Settings {
  const base = createDefaultData().settings
  const source = safeObject(raw)
  // 起始单元上限随教材而定：不同教材单元数从 3 到 20 不等，这里放宽到 20，
  // 具体是否越界由教材面板在实际选择时约束
  const startUnit = Number.isFinite(source.startUnit)
    ? Math.min(20, Math.max(1, Math.round(Number(source.startUnit))))
    : base.startUnit
  const textbookId =
    typeof source.textbookId === 'string' && source.textbookId.length > 0 && source.textbookId.length <= 64
      ? source.textbookId
      : undefined
  return {
    pin:
      typeof source.pin === 'string' && source.pin.length <= 8 ? source.pin : base.pin,
    // 老数据没有这个标记时整个键都不写，由 parentPin.ts 按旧规则判断是否设过
    ...(typeof source.parentPinSet === 'boolean' ? { parentPinSet: source.parentPinSet } : {}),
    sound: typeof source.sound === 'boolean' ? source.sound : base.sound,
    reduceMotion:
      typeof source.reduceMotion === 'boolean' ? source.reduceMotion : base.reduceMotion,
    startUnit,
    autoSpeak: typeof source.autoSpeak === 'boolean' ? source.autoSpeak : base.autoSpeak,
    ...(textbookId ? { textbookId } : {}),
  }
}

/** 宠物状态 */
function normalizePet(raw: unknown): PetState {
  const base = createDefaultData().pet
  const source = safeObject(raw)
  return {
    name:
      typeof source.name === 'string' && source.name.trim().length > 0
        ? source.name.slice(0, 20)
        : base.name,
    level: Math.max(1, Math.floor(safeNumber(source.level, base.level, 1))),
    xp: Math.floor(safeNumber(source.xp, base.xp)),
    fullness: Math.min(100, Math.floor(safeNumber(source.fullness, base.fullness))),
    lastFedAt: typeof source.lastFedAt === 'string' ? source.lastFedAt : base.lastFedAt,
  }
}

/** 每日任务 */
function normalizeDailyTask(raw: unknown): GameData['dailyTask'] {
  const base = createDefaultData().dailyTask
  const source = safeObject(raw)
  return {
    date: typeof source.date === 'string' && source.date.length > 0 ? source.date : base.date,
    clearedLevels: Math.floor(safeNumber(source.clearedLevels, 0)),
    claimed: typeof source.claimed === 'boolean' ? source.claimed : base.claimed,
    earnedPoints: Math.floor(safeNumber(source.earnedPoints, 0)),
  }
}

/**
 * 跨版本读取：缺字段用默认值补齐，类型异常就地修正，避免旧数据导致页面崩溃，
 * 也避免产出服务端拒绝的形状（否则 PUT /api/data 一直 400，同步形同虚设）。
 */
export function normalizeData(raw: unknown): GameData {
  const base = createDefaultData()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  const source = raw as Partial<GameData>

  const merged: GameData = {
    schemaVersion: SCHEMA_VERSION,
    updatedAt:
      typeof source.updatedAt === 'string' && Number.isFinite(Date.parse(source.updatedAt))
        ? source.updatedAt
        : '',
    nickname:
      typeof source.nickname === 'string' &&
      source.nickname.trim().length > 0 &&
      source.nickname.length <= 40
        ? source.nickname
        : base.nickname,
    level: Math.max(0, Math.floor(safeNumber(source.level, base.level))),
    xp: Math.floor(safeNumber(source.xp, base.xp)),
    coins: Math.floor(safeNumber(source.coins, base.coins)),
    inventory: normalizeInventory(source.inventory),
    totalFeeds: Math.floor(safeNumber(source.totalFeeds, base.totalFeeds)),
    streak: Math.floor(safeNumber(source.streak, base.streak)),
    lastStudyDate:
      typeof source.lastStudyDate === 'string' ? source.lastStudyDate : base.lastStudyDate,
    pet: normalizePet(source.pet),
    levelClears: normalizeLevelClears(source.levelClears),
    wordProgress: normalizeWordProgress(source.wordProgress),
    wrongBook: safeStringList(source.wrongBook, 500),
    dailyTask: normalizeDailyTask(source.dailyTask),
    claimedSessions: safeStringList(source.claimedSessions, 2000),
    customBooks: normalizeCustomBooks(source.customBooks),
    settings: normalizeSettings(source.settings),
    lastResult: normalizeLastResult(source.lastResult),
  }
  // 每日任务跨天重置（含当日金币）
  if (merged.dailyTask.date !== todayString()) {
    merged.dailyTask = {
      date: todayString(),
      clearedLevels: 0,
      claimed: false,
      earnedPoints: 0,
    }
  }
  return merged
}

/** 服务端固定使用默认教材的账号：与 server.mjs 的 CHILD_USERNAME 默认值保持一致 */
export const LOCKED_TEXTBOOK_USERNAME = 'lebao'

/**
 * 导入备份时生成唯一一份待恢复数据：服务端与本地都使用它。
 * - 先规范化，保证能通过服务端校验；
 * - 家长中心密码一律清除，导入后必须重新设置；
 * - 固定教材账号按服务端同一规则纠正，避免本地与服务器存下两套教材设置。
 */
export function sanitizeImportedData(raw: unknown, username: string): GameData {
  const fresh = normalizeData(raw)
  const settings = { ...fresh.settings, pin: '', parentPinSet: false }
  if (username === LOCKED_TEXTBOOK_USERNAME) {
    delete settings.textbookId
    settings.startUnit = Math.min(6, Math.max(1, Math.round(settings.startUnit)))
  }
  return { ...fresh, settings }
}

export function loadData(): GameData {
  if (typeof window === 'undefined' || !activeUser) return createDefaultData()
  try {
    const raw = window.localStorage.getItem(userStorageKey(activeUser))
    if (!raw) return createDefaultData()
    return normalizeData(JSON.parse(raw))
  } catch {
    return createDefaultData()
  }
}

export function saveData(data: GameData): void {
  if (typeof window === 'undefined' || !activeUser) return
  try {
    window.localStorage.setItem(userStorageKey(activeUser), JSON.stringify(data))
  } catch (error) {
    // 存储空间已满或被禁用时不影响本次学习
    console.warn('保存学习数据失败', error)
  }
}

export function clearData(): void {
  if (typeof window === 'undefined' || !activeUser) return
  window.localStorage.removeItem(userStorageKey(activeUser))
  window.localStorage.removeItem(syncMetaKey(activeUser))
}

export interface LocalSyncMeta {
  /** 每次本地修改递增，用于判断异步 push 期间是否又产生了新改动 */
  seq: number
  /** true=有未上传修改；false=已确认与服务端一致；null=旧版本没有记录，按未知处理 */
  dirty: boolean | null
  /** 用户显式清零/切换教材：同步时必须覆盖远端，不能用合并把旧进度复活 */
  forceOverwrite: boolean
  /** 上一次确认过的服务端 revision；判断新旧时以它为准，避免设备时钟偏差覆盖新数据 */
  lastRemoteRevision: number
}

function syncMetaKey(username: string): string {
  return `${SYNC_META_PREFIX}${username}`
}

export function readLocalSyncMeta(): LocalSyncMeta {
  const fallback: LocalSyncMeta = { seq: 0, dirty: null, forceOverwrite: false, lastRemoteRevision: 0 }
  if (typeof window === 'undefined' || !activeUser) return fallback
  try {
    const raw = window.localStorage.getItem(syncMetaKey(activeUser))
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<LocalSyncMeta>
    return {
      seq: Number.isFinite(parsed.seq) ? Math.max(0, Math.floor(Number(parsed.seq))) : 0,
      dirty: typeof parsed.dirty === 'boolean' ? parsed.dirty : null,
      forceOverwrite: parsed.forceOverwrite === true,
      lastRemoteRevision: Number.isFinite(parsed.lastRemoteRevision)
        ? Math.max(0, Math.floor(Number(parsed.lastRemoteRevision)))
        : 0,
    }
  } catch {
    return fallback
  }
}

/** 记住服务器返回的 revision；后续比较新旧时优先用它，而不是设备本地时间戳 */
export function rememberRemoteRevision(revision: number): void {
  const current = readLocalSyncMeta()
  const next = Number.isFinite(revision) ? Math.max(current.lastRemoteRevision, Math.floor(revision)) : current.lastRemoteRevision
  if (next === current.lastRemoteRevision) return
  writeLocalSyncMeta({ ...current, lastRemoteRevision: next })
}

function writeLocalSyncMeta(meta: LocalSyncMeta): void {
  if (typeof window === 'undefined' || !activeUser) return
  try {
    window.localStorage.setItem(syncMetaKey(activeUser), JSON.stringify(meta))
  } catch (error) {
    console.warn('保存同步状态失败', error)
  }
}

/** 记录一次本地修改；返回修改序号，供 push 成功后按序清除 dirty */
export function noteLocalMutation(options: { forceOverwrite?: boolean } = {}): number {
  const current = readLocalSyncMeta()
  const next: LocalSyncMeta = {
    seq: current.seq + 1,
    dirty: true,
    forceOverwrite: current.forceOverwrite || options.forceOverwrite === true,
    lastRemoteRevision: current.lastRemoteRevision,
  }
  writeLocalSyncMeta(next)
  return next.seq
}

/** 只有序号仍一致时才清除 dirty，避免清掉 push 进行中新增的修改 */
export function markLocalClean(seq?: number): void {
  const current = readLocalSyncMeta()
  if (seq !== undefined && seq !== current.seq) return
  writeLocalSyncMeta({ ...current, dirty: false, forceOverwrite: false })
}

function userStorageKey(username: string): string {
  return `${USER_STORAGE_PREFIX}${username}`
}

/**
 * 切换当前用户：之后的读写都落到该用户自己的 localStorage 键上。
 * 首次切换到某个用户时，如果该用户名下还没有数据，把旧版单用户数据复制过来，
 * 保证升级后原有学习记录不丢失。
 */
export function setStorageUser(username: string): void {
  activeUser = username.trim()
  if (typeof window === 'undefined' || !activeUser) return
  if (activeUser !== LEGACY_OWNER_USERNAME) return
  try {
    const key = userStorageKey(activeUser)
    if (window.localStorage.getItem(key) !== null) return
    const legacy = window.localStorage.getItem(LEGACY_STORAGE_KEY)
    if (legacy !== null) window.localStorage.setItem(key, legacy)
  } catch (error) {
    console.warn('迁移本地学习数据失败', error)
  }
}

export function clearStorageUser(): void {
  activeUser = ''
}

export function getStorageUser(): string {
  return activeUser
}

/** 记住最后一次登录成功的账号，服务器不可达时允许离线进入 */
const LAST_USER_KEY = 'word-adventure:last-user'

export function rememberLastUser(user: SessionUser): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(LAST_USER_KEY, JSON.stringify(user))
  } catch {
    // 忽略存储异常，离线入口只是便利功能
  }
}

export function recallLastUser(): SessionUser | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(LAST_USER_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { username?: unknown; role?: unknown }
    if (typeof parsed.username !== 'string' || parsed.username.length === 0) return null
    return { username: parsed.username, role: parsed.role === 'admin' ? 'admin' : 'user' }
  } catch {
    return null
  }
}

export function forgetLastUser(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(LAST_USER_KEY)
  } catch {
    // 忽略存储异常
  }
}

/** 学习进度里 nextReviewAt 已到期（或从未设置） */
export function isDue(progress: WordProgress | undefined, now = new Date()): boolean {
  if (!progress) return true
  if (!progress.nextReviewAt) return true
  return new Date(progress.nextReviewAt).getTime() <= now.getTime()
}
