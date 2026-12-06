/**
 * 家长中心密码规则。
 *
 * 旧版本所有账号的家长密码默认值都是 1234，等于没有密码 —— 谁都能进家长中心。
 * 现在把 1234 当作「尚未设置」的标记：
 *   - 未设置：进入家长中心时必须先设置自己的 4 位数字密码
 *   - 已设置：用自己的密码进入，教材选择等设置项都在密码门之后
 *
 * 新密码统一 4 位数字；历史版本允许 4-6 位，读取时仍兼容旧密码，避免把家长挡在门外。
 */

/** 旧版本遗留的默认密码，等价于「未设置」 */
export const LEGACY_DEFAULT_PIN = '1234'

/** 新设置的密码位数：4 位数字 */
export const PIN_LENGTH = 4

/** 历史密码允许 4-6 位，兼容老账号 */
const LEGACY_PIN_PATTERN = /^\d{4,6}$/

/** 新密码只收 4 位数字 */
const NEW_PIN_PATTERN = /^\d{4}$/

/**
 * 是否已经设置过家长密码。
 * 1234 是旧默认密码，等同于没设置过。
 */
export function isParentPinSet(pin: string | undefined | null): boolean {
  if (typeof pin !== 'string') return false
  if (pin === LEGACY_DEFAULT_PIN) return false
  return LEGACY_PIN_PATTERN.test(pin)
}

/**
 * 新设置的密码是否合法：4 位数字，且不能继续用旧默认密码 1234。
 */
export function isValidNewPin(pin: string): boolean {
  if (!NEW_PIN_PATTERN.test(pin)) return false
  return pin !== LEGACY_DEFAULT_PIN
}

/** 设置密码失败时的提示文案 */
export function newPinError(pin: string): string {
  if (pin.length !== PIN_LENGTH) return '请输入4个数字'
  if (pin === LEGACY_DEFAULT_PIN) return '不能使用默认密码 1234'
  return '请输入4个数字'
}
