import type { GameData } from '../types'

export const COIN_PER_CORRECT = 2
export const XP_PER_CORRECT = 2
export const PET_XP_PER_CORRECT = 1
export const DAILY_BONUS_COINS = 20
export const XP_PER_LEVEL = 100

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
  petXp: number
  dailyBonus: number
}

/** 关卡奖励：答题奖励 + 星级奖励 + 当日首次通关奖励 */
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
    petXp: correct * PET_XP_PER_CORRECT,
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

/** 关卡是否解锁：第 1 关默认解锁，其余需通过前一关 */
export function isLevelUnlocked(levelId: number, data: Pick<GameData, 'levelClears'>): boolean {
  if (levelId <= 1) return true
  return Boolean(data.levelClears[String(levelId - 1)])
}
