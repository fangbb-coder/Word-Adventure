import { describe, expect, it } from 'vitest'
import {
  computeLevelReward,
  DAILY_POINTS_CAP,
  FEEDS_PER_PET_LEVEL,
  feedsInLevel,
  getDecayedFullness,
  levelFromXp,
  PERFECT_BONUS,
  petLevelFromFeeds,
  POINTS_PER_LEVEL,
  STREAK_BONUS,
  starsFor,
  xpInLevel,
  type RewardContext,
} from './reward'

const baseContext: RewardContext = {
  todayEarned: 0,
  streak: 1,
  levelAlreadyCleared: false,
  firstToday: false,
}

describe('starsFor', () => {
  it('90% 及以上三星', () => {
    expect(starsFor(9, 10)).toBe(3)
    expect(starsFor(10, 10)).toBe(3)
  })

  it('70%-89% 两星', () => {
    expect(starsFor(7, 10)).toBe(2)
    expect(starsFor(8, 10)).toBe(2)
  })

  it('低于 70% 一星', () => {
    expect(starsFor(6, 10)).toBe(1)
    expect(starsFor(0, 10)).toBe(1)
  })

  it('题数为 0 时保底一星', () => {
    expect(starsFor(0, 0)).toBe(1)
  })
})

describe('computeLevelReward 金币规则', () => {
  it('完成一关得基础金币 10', () => {
    const reward = computeLevelReward(7, 10, baseContext)
    expect(reward.coins).toBe(POINTS_PER_LEVEL)
    expect(reward.stars).toBe(2)
    expect(reward.breakdown.perfect).toBe(0)
  })

  it('全对额外 +5', () => {
    const reward = computeLevelReward(10, 10, baseContext)
    expect(reward.coins).toBe(POINTS_PER_LEVEL + PERFECT_BONUS)
    expect(reward.breakdown.perfect).toBe(PERFECT_BONUS)
  })

  it('当日首次练习双倍', () => {
    const reward = computeLevelReward(10, 10, { ...baseContext, firstToday: true })
    expect(reward.coins).toBe((POINTS_PER_LEVEL + PERFECT_BONUS) * 2)
    expect(reward.breakdown.doubled).toBe(true)
  })

  it('重练同一关只给半分', () => {
    const reward = computeLevelReward(10, 10, { ...baseContext, levelAlreadyCleared: true })
    expect(reward.coins).toBe(Math.floor((POINTS_PER_LEVEL + PERFECT_BONUS) / 2))
    expect(reward.breakdown.halved).toBe(true)
  })

  it('连续第 3 天起额外 +10', () => {
    const reward = computeLevelReward(10, 10, { ...baseContext, streak: 3 })
    expect(reward.coins).toBe(POINTS_PER_LEVEL + PERFECT_BONUS + STREAK_BONUS)
    expect(reward.breakdown.streakBonus).toBe(STREAK_BONUS)
  })

  it('连续第 2 天没有连续奖励', () => {
    const reward = computeLevelReward(10, 10, { ...baseContext, streak: 2 })
    expect(reward.breakdown.streakBonus).toBe(0)
  })

  it('每日上限截断', () => {
    const reward = computeLevelReward(10, 10, {
      ...baseContext,
      todayEarned: DAILY_POINTS_CAP - 5,
    })
    expect(reward.coins).toBe(5)
    expect(reward.breakdown.capped).toBe(true)
  })

  it('当日金币已达上限时不再增加', () => {
    const reward = computeLevelReward(10, 10, { ...baseContext, todayEarned: DAILY_POINTS_CAP })
    expect(reward.coins).toBe(0)
    expect(reward.breakdown.capped).toBe(true)
  })

  it('玩家经验规则不变：答对 2 点 + 星级经验', () => {
    expect(computeLevelReward(10, 10, baseContext).xp).toBe(10 * 2 + 20)
  })
})

describe('玩家等级经验', () => {
  it('每 100 经验升一级', () => {
    expect(levelFromXp(0)).toBe(1)
    expect(levelFromXp(99)).toBe(1)
    expect(levelFromXp(100)).toBe(2)
    expect(levelFromXp(250)).toBe(3)
  })

  it('当前等级经验百分比', () => {
    expect(xpInLevel(150)).toEqual({ current: 50, required: 100, percent: 50 })
  })
})

describe('宠物等级（累计喂养次数）', () => {
  it('每喂养 5 次升一级', () => {
    expect(FEEDS_PER_PET_LEVEL).toBe(5)
    expect(petLevelFromFeeds(0)).toBe(1)
    expect(petLevelFromFeeds(4)).toBe(1)
    expect(petLevelFromFeeds(5)).toBe(2)
    expect(petLevelFromFeeds(12)).toBe(3)
  })

  it('当前等级喂养进度', () => {
    expect(feedsInLevel(7)).toEqual({ current: 2, required: 5, percent: 40, total: 7 })
  })
})

describe('饱食度衰减', () => {
  // 固定一个"当前时间"：2026-12-01 09:00（本地时区）
  const now = new Date(2026, 11, 1, 9, 0, 0).getTime()

  it('同一天不衰减', () => {
    const lastFedAt = new Date(2026, 11, 1, 8, 0, 0).toISOString()
    expect(getDecayedFullness({ fullness: 100, lastFedAt }, now)).toBe(100)
  })

  it('过一个自然日衰减 25', () => {
    const lastFedAt = new Date(2026, 10, 30, 23, 0, 0).toISOString()
    expect(getDecayedFullness({ fullness: 100, lastFedAt }, now)).toBe(75)
  })

  it('连续多日衰减到 0 后不再为负', () => {
    const lastFedAt = new Date(2026, 10, 27, 0, 0, 0).toISOString()
    expect(getDecayedFullness({ fullness: 100, lastFedAt }, now)).toBe(0)
  })

  it('没有 lastFedAt 时返回存储值（旧数据兼容）', () => {
    expect(getDecayedFullness({ fullness: 80, lastFedAt: null }, now)).toBe(80)
    expect(getDecayedFullness({ fullness: 80 }, now)).toBe(80)
  })

  it('存储值被限制在 0~100', () => {
    const lastFedAt = new Date(2026, 11, 1, 8, 0, 0).toISOString()
    expect(getDecayedFullness({ fullness: 150, lastFedAt }, now)).toBe(100)
    expect(getDecayedFullness({ fullness: -10, lastFedAt: null }, now)).toBe(0)
  })
})
