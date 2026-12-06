import { describe, expect, it } from 'vitest'
import {
  LEGACY_DEFAULT_PIN,
  PIN_FORMAT_ERROR,
  PIN_LENGTH,
  isParentPinSet,
  isValidNewPin,
} from './parentPin'

describe('家长中心密码规则', () => {
  it('用户可以自己设 1234（不再禁止）', () => {
    expect(LEGACY_DEFAULT_PIN).toBe('1234')
    expect(isValidNewPin('1234')).toBe(true)
    // 设过之后由标记位确认，不会被当成「未设置」
    expect(isParentPinSet('1234', true)).toBe(true)
  })

  it('新密码必须是 4 位数字', () => {
    expect(PIN_LENGTH).toBe(4)
    expect(isValidNewPin('2345')).toBe(true)
    expect(isValidNewPin('123')).toBe(false)
    expect(isValidNewPin('12345')).toBe(false)
    expect(isValidNewPin('23a5')).toBe(false)
    expect(PIN_FORMAT_ERROR).toBe('请输入4个数字')
  })

  it('显式标记优先：设过就是设过', () => {
    expect(isParentPinSet('2345', true)).toBe(true)
    expect(isParentPinSet('', true)).toBe(true)
    expect(isParentPinSet('2345', false)).toBe(false)
    expect(isParentPinSet('', false)).toBe(false)
  })

  it('老数据没有标记时按旧规则判断', () => {
    // 旧默认密码视为未设置
    expect(isParentPinSet('1234', undefined)).toBe(false)
    expect(isParentPinSet('', undefined)).toBe(false)
    expect(isParentPinSet(undefined, undefined)).toBe(false)
    // 自己设过的其它密码（含历史的 5-6 位）视为已设置
    expect(isParentPinSet('2345', undefined)).toBe(true)
    expect(isParentPinSet('12345', undefined)).toBe(true)
    expect(isParentPinSet('123456', undefined)).toBe(true)
    expect(isParentPinSet('abcd', undefined)).toBe(false)
    expect(isParentPinSet('123', undefined)).toBe(false)
  })
})
