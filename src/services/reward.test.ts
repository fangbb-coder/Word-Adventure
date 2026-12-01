import { describe, expect, it } from 'vitest'
import {
  computeLevelReward,
  COIN_PER_CORRECT,
  DAILY_BONUS_COINS,
  getDecayedFullness,
  levelFromXp,
  petLevelFromXp,
  starsFor,
  xpInLevel,
} from './reward'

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

describe('computeLevelReward', () => {
  it('当日首次通关包含每日奖励', () => {
    const reward = computeLevelReward(10, 10, false)
    expect(reward.stars).toBe(3)
    expect(reward.dailyBonus).toBe(DAILY_BONUS_COINS)
    expect(reward.coins).toBe(10 * COIN_PER_CORRECT + 10 + DAILY_BONUS_COINS)
  })

  it('当日非首次通关不重复发放每日奖励', () => {
    const reward = computeLevelReward(10, 10, true)
    expect(reward.dailyBonus).toBe(0)
    expect(reward.coins).toBe(10 * COIN_PER_CORRECT + 10)
  })
})

describe('等级经验', () => {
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

describe('宠物等级', () => {
  it('每 50 宠物经验升一级', () => {
    expect(petLevelFromXp(0)).toBe(1)
    expect(petLevelFromXp(49)).toBe(1)
    expect(petLevelFromXp(50)).toBe(2)
    expect(petLevelFromXp(120)).toBe(3)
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
