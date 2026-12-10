/** 把 ISO 时间字符串转成“本地日期键”（YYYY-MM-DD），避免直接截取 UTC 日期导致凌晨归错天 */
export function toLocalDateKey(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  // 先按本地时区偏移移到本地零点，再用 ISO 的年月日部分，避免依赖 Intl/格式化库
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 10)
}
