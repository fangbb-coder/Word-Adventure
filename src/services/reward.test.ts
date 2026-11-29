import { describe, expect, it } from 'vitest'
import { computeLevelReward, COIN_PER_CORRECT, DAILY_BONUS_COINS, levelFromXp, starsFor, xpInLevel } from './reward'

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
