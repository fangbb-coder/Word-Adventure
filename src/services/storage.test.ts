import { describe, expect, it } from 'vitest'
import { validateData } from '../../server/validate.mjs'
import { createDefaultData, normalizeData, SCHEMA_VERSION, todayString } from './storage'

/** 构造一份"被污染"的本地数据：字段类型异常、缺字段、超长 */
function dirtyData(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    nickname: '',
    level: 'not-a-number',
    xp: -50,
    coins: 'abc',
    streak: Number.NaN,
    totalFeeds: -3,
    inventory: { apple: 2, cake: -1, bread: 'x' },
    levelClears: [],
    wordProgress: [],
    wrongBook: [123, 'doctor', ''],
    claimedSessions: [null, 'session-1'],
    customBooks: [{ id: 'book-1', name: 'x'.repeat(80), words: 'not-an-array' }],
    dailyTask: { date: '1999-01-01', clearedLevels: 'many', claimed: 'yes', earnedPoints: -9 },
    settings: { pin: 123456789, sound: 'yes', reduceMotion: 1, startUnit: 99, autoSpeak: false },
    lastResult: { levelId: 'x' },
    pet: { name: '', level: 0, xp: -1, fullness: 999, lastFedAt: 123 },
  }
}

describe('normalizeData', () => {
  it('缺字段时用默认值补齐', () => {
    const data = normalizeData({})
    expect(data.schemaVersion).toBe(SCHEMA_VERSION)
    expect(data.nickname).toBe('小冒险家')
    expect(data.settings.pin).toBe('1234')
    expect(data.settings.startUnit).toBe(1)
  })

  it('非对象输入返回默认数据', () => {
    expect(normalizeData(null).nickname).toBe('小冒险家')
    expect(normalizeData('nope').nickname).toBe('小冒险家')
    expect(normalizeData([]).nickname).toBe('小冒险家')
  })

  it('旧数据里为空的 wordId 会按 map 的 key 补齐', () => {
    const data = normalizeData({
      wordProgress: {
        doctor: { wordId: '', correctCount: 1, incorrectCount: 2, masteryLevel: 0 },
      },
    })
    expect(data.wordProgress.doctor.wordId).toBe('doctor')
    expect(data.wordProgress.doctor.incorrectCount).toBe(2)
  })

  it('数值字段被夹到合法范围', () => {
    const data = normalizeData(dirtyData())
    expect(Number.isFinite(data.level)).toBe(true)
    expect(data.level).toBeGreaterThanOrEqual(0)
    expect(data.xp).toBeGreaterThanOrEqual(0)
    expect(data.coins).toBeGreaterThanOrEqual(0)
    expect(data.streak).toBeGreaterThanOrEqual(0)
    expect(data.totalFeeds).toBeGreaterThanOrEqual(0)
    expect(data.pet.fullness).toBeLessThanOrEqual(100)
  })

  it('设置字段类型异常时回落到默认值', () => {
    const data = normalizeData(dirtyData())
    expect(data.settings.pin).toBe('1234')
    // 越界的起始单元夹到 1-6（服务端只接受这个范围）
    expect(data.settings.startUnit).toBe(6)
    expect(typeof data.settings.sound).toBe('boolean')
    expect(typeof data.settings.reduceMotion).toBe('boolean')
    expect(data.settings.autoSpeak).toBe(false)
  })

  it('跨天的每日任务被重置', () => {
    const data = normalizeData(dirtyData())
    expect(data.dailyTask.date).toBe(todayString())
    expect(data.dailyTask.clearedLevels).toBe(0)
    expect(data.dailyTask.earnedPoints).toBe(0)
  })

  it('归一化后的数据一定能通过服务端校验（否则同步会永久 400）', () => {
    expect(validateData(normalizeData(dirtyData()))).toBe(true)
    expect(validateData(normalizeData(createDefaultData()))).toBe(false)
  })

  it('默认数据补上时间戳后也能通过服务端校验', () => {
    const data = { ...createDefaultData(), updatedAt: new Date().toISOString() }
    expect(validateData(data)).toBe(true)
  })
})
