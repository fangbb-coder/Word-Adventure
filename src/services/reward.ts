/** 玩家学习线：答题 → 金币 + 玩家经验 → 玩家等级 */
export const COIN_PER_CORRECT = 2
export const XP_PER_CORRECT = 2
export const DAILY_BONUS_COINS = 20
export const XP_PER_LEVEL = 100

/**
 * 宠物养成线：与玩家学习线解耦。
 * 宠物经验**只来自喂食**，答题不再给宠物经验。
 * 饱食度只增不减会导致喂食卡死，因此按自然日衰减，需要定期喂。
 */
export const PET_LEVEL_XP = 50 // 宠物每升一级所需经验
export const FEED_COST = 10 // 喂食花费金币
export const FEED_FULLNESS = 25 // 喂食恢复饱食度
export const FEED_PET_XP = 5 // 喂食获得宠物经验（宠物经验唯一来源）
export const FULLNESS_MAX = 100
export const FULLNESS_DECAY_PER_DAY = 25 // 饱食度每个自然日衰减

/** 星级：正确率 ≥90% 三星，≥70% 两星，其余一星 */
export function starsFor(correct: number, total: number): 1 | 2 | 3 {
  if (total <= 0) return 1
  const accuracy = correct / total
  if (accuracy >= 0.9) return 3
  if (accuracy >= 0.7) return 2
  return 1
}

const STAR_REWARD: Record<number, { coins: number; xp: number }> = {
  1: { coins: 3, xp: 6 },
  2: { coins: 6, xp: 12 },
  3: { coins: 10, xp: 20 },
}

export interface LevelReward {
  stars: 1 | 2 | 3
  coins: number
  xp: number
  dailyBonus: number
}

/** 关卡奖励：答题奖励 + 星级奖励 + 当日首次通关奖励（只影响玩家线，不给宠物经验） */
export function computeLevelReward(
  correct: number,
  total: number,
  dailyAlreadyCleared: boolean,
): LevelReward {
  const stars = starsFor(correct, total)
  const starBonus = STAR_REWARD[stars]
  const dailyBonus = dailyAlreadyCleared ? 0 : DAILY_BONUS_COINS
  return {
    stars,
    coins: correct * COIN_PER_CORRECT + starBonus.coins + dailyBonus,
    xp: correct * XP_PER_CORRECT + starBonus.xp,
    dailyBonus,
  }
}

export function levelFromXp(xp: number): number {
  return Math.floor(xp / XP_PER_LEVEL) + 1
}

export function xpInLevel(xp: number): { current: number; required: number; percent: number } {
  const current = xp % XP_PER_LEVEL
  return { current, required: XP_PER_LEVEL, percent: Math.round((current / XP_PER_LEVEL) * 100) }
}

/** 宠物等级：每 PET_LEVEL_XP 点经验升一级 */
export function petLevelFromXp(petXp: number): number {
  return Math.floor(petXp / PET_LEVEL_XP) + 1
}

export function petXpInLevel(petXp: number): {
  current: number
  required: number
  percent: number
} {
  const current = petXp % PET_LEVEL_XP
  return {
    current,
    required: PET_LEVEL_XP,
    percent: Math.round((current / PET_LEVEL_XP) * 100),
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
