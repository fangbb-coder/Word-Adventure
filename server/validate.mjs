/**
 * 学习数据写入前的结构校验（服务端与前端测试共用）。
 *
 * 规则与前端 src/services/storage.ts 的 normalizeData 配套：
 * 前端保证产出的数据一定满足这里的规则，避免同步时被永久拒绝。
 */

/** 允许的客户端时间漂移；超过即拒绝，防止用远期 updatedAt 压制真实数据 */
export const MAX_FUTURE_SKEW_MS = 10 * 60 * 1000
/** 错词本条数上限 */
export const MAX_WRONG_BOOK = 500
/** 自定义词表数量上限 */
export const MAX_CUSTOM_BOOKS = 50
/** 单个词表最大词数 */
export const MAX_BOOK_WORDS = 500
/** 已发放结算 ID 的条数上限 */
export const MAX_CLAIMED_SESSIONS = 2000
/** 学习进度条数上限 */
export const MAX_WORD_PROGRESS = 2000
/** 通关记录条数上限 */
export const MAX_LEVEL_CLEARS = 64

/**
 * 写入前的基本结构校验：只接受本应用的数据形状，
 * 防止外部把任意 JSON 灌进存储（垃圾数据会随同步回灌到孩子的设备）。
 * 允许存在额外字段以保持向前兼容。
 */
export function validateData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false
  if (!Number.isFinite(data.schemaVersion)) return false
  if (typeof data.nickname !== 'string' || data.nickname.length === 0 || data.nickname.length > 40) return false
  // updatedAt 是同步时序判断依据，必须是能被解析的时间戳，且不允许未来时间（防投毒）
  if (typeof data.updatedAt !== 'string') return false
  const updatedAt = Date.parse(data.updatedAt)
  if (Number.isNaN(updatedAt) || updatedAt > Date.now() + MAX_FUTURE_SKEW_MS) return false
  if (!Number.isFinite(data.level) || data.level < 0) return false
  if (!Number.isFinite(data.xp) || data.xp < 0) return false
  if (!Number.isFinite(data.coins) || data.coins < 0) return false
  if (!Number.isFinite(data.streak) || data.streak < 0) return false
  if (typeof data.settings !== 'object' || data.settings === null || Array.isArray(data.settings)) return false
  const settings = data.settings
  if (typeof settings.pin !== 'string' || settings.pin.length > 8) return false
  // 起始单元上限随教材而定：不同教材单元数 3-20 不等
  if (!Number.isFinite(settings.startUnit) || settings.startUnit < 1 || settings.startUnit > 20) return false
  // 家长密码设置标记：存在时必须是布尔值
  if (settings.parentPinSet !== undefined && typeof settings.parentPinSet !== 'boolean') return false
  for (const key of ['sound', 'reduceMotion', 'autoSpeak']) {
    if (key in settings && typeof settings[key] !== 'boolean') return false
  }
  // 选用的教材 ID：缺省表示默认教材，因此只有存在时才校验
  if ('textbookId' in settings && settings.textbookId !== undefined) {
    if (typeof settings.textbookId !== 'string' || settings.textbookId.length === 0) return false
    if (settings.textbookId.length > 64) return false
  }
  if (!Array.isArray(data.wrongBook) || data.wrongBook.length > MAX_WRONG_BOOK) return false
  if (data.wrongBook.some((id) => typeof id !== 'string' || id.length > 64)) return false
  if (!Array.isArray(data.customBooks) || data.customBooks.length > MAX_CUSTOM_BOOKS) return false
  if (
    data.customBooks.some(
      (book) =>
        !book ||
        typeof book !== 'object' ||
        typeof book.id !== 'string' ||
        typeof book.name !== 'string' ||
        book.name.length > 30 ||
        !Array.isArray(book.words) ||
        book.words.length > MAX_BOOK_WORDS,
    )
  )
    return false
  if (!Array.isArray(data.claimedSessions) || data.claimedSessions.length > MAX_CLAIMED_SESSIONS) return false
  if (data.claimedSessions.some((id) => typeof id !== 'string' || id.length > 64)) return false
  if (
    typeof data.wordProgress !== 'object' ||
    data.wordProgress === null ||
    Array.isArray(data.wordProgress) ||
    Object.keys(data.wordProgress).length > MAX_WORD_PROGRESS
  )
    return false
  if (
    typeof data.levelClears !== 'object' ||
    data.levelClears === null ||
    Array.isArray(data.levelClears) ||
    Object.keys(data.levelClears).length > MAX_LEVEL_CLEARS
  )
    return false
  return true
}
