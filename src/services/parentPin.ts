/**
 * 家长中心密码规则。
 *
 * 现在没有默认密码：家长第一次进家长中心必须自己设一个 4 位数字密码，
 * 1234 也可以自己设，不再禁止。
 *
 * 「是否设置过」由 settings.parentPinSet 标记，不看密码值本身：
 *   - true：家长自己设过（4 位数字）
 *   - false：还没设
 *   - undefined：老数据没有这个标记，退回旧规则判断
 *
 * 退回规则只用于迁移老数据：旧版本禁止把 1234 设成密码，
 * 所以老数据里的 1234 必然是系统默认值、不是用户设的，可以安全当成「未设置」。
 */

/** 旧版本遗留的默认密码，仅用于识别老数据 */
export const LEGACY_DEFAULT_PIN = '1234'

/** 新设置的密码位数：4 位数字 */
export const PIN_LENGTH = 4

/** 密码位数不对时的统一提示 */
export const PIN_FORMAT_ERROR = '请输入4个数字'

/** 历史密码允许 4-6 位，兼容老账号 */
const LEGACY_PIN_PATTERN = /^\d{4,6}$/

/** 新密码只收 4 位数字 */
const NEW_PIN_PATTERN = /^\d{4}$/

/**
 * 是否已经设置过家长密码。
 * @param pin 当前保存的密码
 * @param flag settings.parentPinSet；老数据为 undefined
 */
export function isParentPinSet(pin: string | undefined | null, flag?: boolean): boolean {
  if (flag === true) return true
  if (flag === false) return false
  // 老数据没有标记：旧默认密码 1234 视为未设置，其它合法密码视为已设置
  if (typeof pin !== 'string') return false
  if (pin === LEGACY_DEFAULT_PIN) return false
  return LEGACY_PIN_PATTERN.test(pin)
}

/** 新设置的密码是否合法：4 位数字（1234 也可以） */
export function isValidNewPin(pin: string): boolean {
  return NEW_PIN_PATTERN.test(pin)
}
