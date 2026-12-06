import { describe, expect, it } from 'vitest'
import { LEGACY_DEFAULT_PIN, PIN_LENGTH, isParentPinSet, isValidNewPin, newPinError } from './parentPin'

describe('家长中心密码规则', () => {
  it('旧默认密码 1234 视为未设置', () => {
    expect(LEGACY_DEFAULT_PIN).toBe('1234')
    expect(isParentPinSet('1234')).toBe(false)
    expect(isParentPinSet('')).toBe(false)
    expect(isParentPinSet(undefined)).toBe(false)
    expect(isParentPinSet(null)).toBe(false)
  })

  it('自己设过的密码算已设置（含历史 5-6 位）', () => {
    expect(isParentPinSet('2345')).toBe(true)
    expect(isParentPinSet('12345')).toBe(true)
    expect(isParentPinSet('123456')).toBe(true)
    expect(isParentPinSet('abcd')).toBe(false)
    expect(isParentPinSet('123')).toBe(false)
  })

  it('新密码必须是 4 位数字且不能是 1234', () => {
    expect(PIN_LENGTH).toBe(4)
    expect(isValidNewPin('2345')).toBe(true)
    expect(isValidNewPin('1234')).toBe(false)
    expect(isValidNewPin('123')).toBe(false)
    expect(isValidNewPin('12345')).toBe(false)
    expect(isValidNewPin('23a5')).toBe(false)
  })

  it('错误提示区分位数不对与沿用默认密码', () => {
    expect(newPinError('123')).toBe('请输入4个数字')
    expect(newPinError('1234')).toBe('不能使用默认密码 1234')
    expect(newPinError('2345')).toBe('请输入4个数字')
  })
})
