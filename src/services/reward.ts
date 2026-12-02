/**
 * 金币规则：学习 → 金币 → 商店买食物 → 喂养小狐狸。
 *
 * 金币沿用 GameData.coins 字段（界面统一称「金币」），封闭循环不引入第二套货币。
 */

/** 完成一关的基础金币 */
export const POINTS_PER_LEVEL = 10
/** 全对（满分）额外金币 */
export const PERFECT_BONUS = 5
/** 连续打卡奖励：第 3 天起每天额外 +10 */
export const STREAK_BONUS = 10
export const STREAK_BONUS_FROM_DAY = 3
/** 每日金币上限，防止刷分 */
export const DAILY_POINTS_CAP = 100

/** 玩家学习线：答题 → 经验 → 玩家等级 */
export const XP_PER_CORRECT = 2
export const XP_PER_LEVEL = 100

/** 宠物养成线：等级只由「累计喂养次数」决定，避免孩子攒分不花 */
export const FEEDS_PER_PET_LEVEL = 5
export const FULLNESS_MAX = 100
/** 饱食度每个自然日衰减 */
export const FULLNESS_DECAY_PER_DAY = 25

/** 星级：正确率 ≥90% 三星，≥70% 两星，其余一星 */
export function starsFor(correct: number, total: number): 1 | 2 | 3 {
  if (total <= 0) return 1
  const accuracy = correct / total
  if (accuracy >= 0.9) return 3
  if (accuracy >= 0.7) return 2
  return 1
}

/** 星级对应的玩家经验奖励（金币已单列，不再按星级发金币） */
const STAR_XP: Record<number, number> = {
  1: 6,
  2: 12,
  3: 20,
}

export interface RewardContext {
  /** 当日已获得的金币 */
  todayEarned: number
  /** 本次打卡后的连续学习天数 */
  streak: number
  /** 该关此前是否已通关（重练只给半分） */
  levelAlreadyCleared: boolean
  /** 是否当日首次完成练习（双倍） */
  firstToday: boolean
}

export interface RewardBreakdown {
  /** 基础金币（未含全对额外分） */
  base: number
  /** 全对额外金币 */
  perfect: number
  /** 连续打卡奖励 */
  streakBonus: number
  /** 当日首次双倍 */
  doubled: boolean
  /** 重练减半 */
  halved: boolean
  /** 是否触达当日金币上限 */
  capped: boolean
}

export interface LevelReward {
  stars: 1 | 2 | 3
  /** 本次最终获得的金币 */
  coins: number
  /** 玩家经验（升级用，规则不变） */
  xp: number
  breakdown: RewardBreakdown
}

/**
 * 单次练习结算：
 * 基础 10 分 + 全对 5 分 → 重练减半 → 当日首次双倍 → 连续第 3 天起 +10 → 每日上限 100。
 */
export function computeLevelReward(
  correct: number,
  total: number,
  context: RewardContext,
): LevelReward {
  const stars = starsFor(correct, total)
  const perfect = total > 0 && correct === total ? PERFECT_BONUS : 0
  const halved = context.levelAlreadyCleared

  let subtotal = POINTS_PER_LEVEL + perfect
  if (halved) subtotal = Math.floor(subtotal / 2)

  const doubled = context.firstToday
  if (doubled) subtotal *= 2

  const streakBonus = context.streak >= STREAK_BONUS_FROM_DAY ? STREAK_BONUS : 0

  const remaining = Math.max(0, DAILY_POINTS_CAP - Math.max(0, context.todayEarned))
  const requested = subtotal + streakBonus
  const capped = requested > remaining
  const coins = Math.min(requested, remaining)

  return {
    stars,
    coins,
    xp: correct * XP_PER_CORRECT + STAR_XP[stars],
    breakdown: {
      base: POINTS_PER_LEVEL,
      perfect,
      streakBonus,
      doubled,
      halved,
      capped,
    },
  }
}

export function levelFromXp(xp: number): number {
  return Math.floor(xp / XP_PER_LEVEL) + 1
}

export function xpInLevel(xp: number): { current: number; required: number; percent: number } {
  const current = xp % XP_PER_LEVEL
  return { current, required: XP_PER_LEVEL, percent: Math.round((current / XP_PER_LEVEL) * 100) }
}

/** 宠物等级：每累计喂养 FEEDS_PER_PET_LEVEL 次升一级 */
export function petLevelFromFeeds(totalFeeds: number): number {
  return Math.floor(Math.max(0, totalFeeds) / FEEDS_PER_PET_LEVEL) + 1
}

export function feedsInLevel(totalFeeds: number): {
  current: number
  required: number
  percent: number
  total: number
} {
  const safe = Math.max(0, totalFeeds)
  const current = safe % FEEDS_PER_PET_LEVEL
  return {
    current,
    required: FEEDS_PER_PET_LEVEL,
    percent: Math.round((current / FEEDS_PER_PET_LEVEL) * 100),
    total: safe,
  }
}

const DAY_MS = 24 * 60 * 60 * 1000

/** 两个时间戳相差的完整自然日数（按本地日历日期，忽略时分秒） */
function diffNaturalDays(fromTs: number, toTs: number): number {
  const from = new Date(fromTs)
  const to = new Date(toTs)
  const fromDay = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime()
  const toDay = new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime()
  return Math.floor((toDay - fromDay) / DAY_MS)
}

/**
 * 计算当前真实饱食度。
 *
 * 存储里的 fullness 是"最后一次喂食后的值"，不直接展示；每过一个自然日
 * 衰减 FULLNESS_DECAY_PER_DAY，最低 0。读取时动态计算，不写回存储，
 * 因此无需数据迁移，旧数据（含已卡在 100 的）打开即自动生效。
 */
export function getDecayedFullness(
  pet: { fullness: number; lastFedAt?: string | null },
  now: number = Date.now(),
): number {
  const stored = Math.max(0, Math.min(FULLNESS_MAX, pet.fullness ?? 0))
  const lastFed = pet.lastFedAt ? Date.parse(pet.lastFedAt) : NaN
  if (Number.isNaN(lastFed) || lastFed <= 0) return stored
  const days = diffNaturalDays(lastFed, now)
  if (days <= 0) return stored
  return Math.max(0, stored - days * FULLNESS_DECAY_PER_DAY)
}
