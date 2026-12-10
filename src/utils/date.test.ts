import { afterEach, describe, expect, it, vi } from 'vitest'
import { toLocalDateKey } from './date'

describe('本地日期键', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('按本地时区换算日期，凌晨不再错误归到前一天', () => {
    // 北京时间比 UTC 快 8 小时，getTimezoneOffset 为 -480
    vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-480)

    expect(toLocalDateKey('2026-12-09T20:30:00.000Z')).toBe('2026-12-10')
  })

  it('非法时间字符串返回空串', () => {
    expect(toLocalDateKey('')).toBe('')
  })
})
