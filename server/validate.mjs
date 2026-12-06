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
  // 宠物状态：字段、类型与范围
  if (typeof data.pet !== 'object' || data.pet === null || Array.isArray(data.pet)) return false
  const pet = data.pet
  if (typeof pet.name !== 'string' || pet.name.length > 20) return false
  if (!Number.isFinite(pet.level) || pet.level < 0 || pet.level > 999) return false
  if (!Number.isFinite(pet.xp) || pet.xp < 0) return false
  if (!Number.isFinite(pet.fullness) || pet.fullness < 0 || pet.fullness > 100) return false
  if (typeof pet.lastFedAt !== 'string' || pet.lastFedAt.length > 40) return false
  // 库存：物品数量为非负整数
  if (typeof data.inventory !== 'object' || data.inventory === null || Array.isArray(data.inventory)) return false
  const inventoryKeys = Object.keys(data.inventory)
  if (inventoryKeys.length > 200) return false
  for (const key of inventoryKeys) {
    const count = data.inventory[key]
    if (typeof count !== 'number' || !Number.isFinite(count) || count < 0 || count > 9999) return false
  }
  // 每日任务：日期格式与计数范围
  if (typeof data.dailyTask !== 'object' || data.dailyTask === null || Array.isArray(data.dailyTask)) return false
  const daily = data.dailyTask
  if (typeof daily.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(daily.date)) return false
  if (!Number.isFinite(daily.clearedLevels) || daily.clearedLevels < 0 || daily.clearedLevels > 9999) return false
  if (typeof daily.claimed !== 'boolean') return false
  if (!Number.isFinite(daily.earnedPoints) || daily.earnedPoints < 0) return false
  // 最近一次结算
  if (data.lastResult !== null && data.lastResult !== undefined) {
    const result = data.lastResult
    if (typeof result !== 'object' || Array.isArray(result)) return false
    if (!Number.isFinite(result.levelId) || result.levelId < 0) return false
    if (!Number.isFinite(result.stars) || result.stars < 0 || result.stars > 3) return false
    if (!Number.isFinite(result.correct) || result.correct < 0) return false
    if (!Number.isFinite(result.total) || result.total < 0) return false
    if (!Number.isFinite(result.coins) || result.coins < 0) return false
    if (!Number.isFinite(result.xp) || result.xp < 0) return false
    if (typeof result.sessionId !== 'string' || result.sessionId.length > 64) return false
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
  // 每个单词的学习进度
  for (const item of Object.values(data.wordProgress)) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return false
    if (typeof item.wordId !== 'string' || item.wordId.length > 64) return false
    if (!Number.isFinite(item.correctCount) || item.correctCount < 0) return false
    if (!Number.isFinite(item.incorrectCount) || item.incorrectCount < 0) return false
    if (!Number.isFinite(item.consecutiveCorrect) || item.consecutiveCorrect < 0) return false
    if (!Number.isFinite(item.masteryLevel) || item.masteryLevel < 0 || item.masteryLevel > 4) return false
    if (typeof item.lastPracticedAt !== 'string' || item.lastPracticedAt.length > 40) return false
    if (typeof item.nextReviewAt !== 'string' || item.nextReviewAt.length > 40) return false
  }
  // 关卡通关记录
  for (const item of Object.values(data.levelClears)) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return false
    if (!Number.isFinite(item.stars) || item.stars < 0 || item.stars > 3) return false
    if (!Number.isFinite(item.bestAccuracy) || item.bestAccuracy < 0 || item.bestAccuracy > 1) return false
    if (typeof item.clearedAt !== 'string' || item.clearedAt.length > 40) return false
  }
  // 自定义词表里的每个词
  for (const book of data.customBooks) {
    for (const word of book.words) {
      if (typeof word !== 'object' || word === null || Array.isArray(word)) return false
      if (typeof word.id !== 'string' || word.id.length > 64) return false
      if (typeof word.word !== 'string' || word.word.length === 0 || word.word.length > 64) return false
      if (typeof word.meaning !== 'string' || word.meaning.length === 0 || word.meaning.length > 128) return false
      if (word.phonetic !== undefined && typeof word.phonetic !== 'string') return false
      if (word.unit !== undefined && !Number.isFinite(word.unit)) return false
    }
  }
  return true
}
