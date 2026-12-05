/** 去除首尾空格、压缩连续空格并统一小写，用于答案比较 */
export function normalizeAnswer(input: string): string {
  return input.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** 判断拼写是否正确；target 与 acceptedAnswers 任一匹配即通过 */
export function isAnswerCorrect(input: string, target: string, acceptedAnswers: string[] = []): boolean {
  const normalized = normalizeAnswer(input)
  if (!normalized) return false
  return [target, ...acceptedAnswers].some((answer) => normalizeAnswer(answer) === normalized)
}

/** 答案去空格后的字母序列，重复字母各自独立 */
export function lettersOf(answer: string): string[] {
  return answer.replace(/\s/g, '').split('')
}

/** 可填写的字符（字母）；连字符、撇号等固定显示 */
export function isLetterChar(char: string): boolean {
  return /[A-Za-z]/.test(char)
}

/** 初始化槽位：固定符号预填，字母留空 */
export function initialFilled(answer: string): (string | null)[] {
  return lettersOf(answer).map((char) => (isLetterChar(char) ? null : char))
}

/** 固定不可编辑的槽位下标 */
export function fixedSlots(answer: string): boolean[] {
  return lettersOf(answer).map((char) => !isLetterChar(char))
}

/** 可填字母数量 */
export function fillableCount(answer: string): number {
  return lettersOf(answer).filter(isLetterChar).length
}

export interface SlotWord {
  /** 单词文本，用于分组渲染 */
  text: string
  /** 该单词第一个字母在槽位中的下标 */
  start: number
  length: number
}

/** 将答案按空格拆分为多组槽位（短语支持） */
export function slotLayout(answer: string): SlotWord[] {
  const result: SlotWord[] = []
  let cursor = 0
  for (const part of answer.split(/\s+/).filter(Boolean)) {
    result.push({ text: part, start: cursor, length: part.length })
    cursor += part.length
  }
  return result
}

export function slotCount(answer: string): number {
  return lettersOf(answer).length
}

export interface LetterTile {
  id: string
  char: string
  /** 来自答案的字母或干扰字母 */
  origin: 'answer' | 'decoy'
}

/** Fisher-Yates 洗牌，保留可注入随机源以便测试 */
export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

const DECOY_POOL = 'abcdefghijklmnopqrstuvwxyz'

/** 为答案生成字母池：答案字母（含重复）+ 少量干扰字母，顺序打乱 */
export function buildLetterTiles(
  answer: string,
  decoyCount = 2,
  random: () => number = Math.random,
): LetterTile[] {
  const chars = lettersOf(answer).filter(isLetterChar)
  const decoys: string[] = []
  for (let i = 0; i < decoyCount; i += 1) {
    decoys.push(DECOY_POOL[Math.floor(random() * DECOY_POOL.length)])
  }
  const tiles = [
    ...chars.map((char) => ({ char, origin: 'answer' as const })),
    ...decoys.map((char) => ({ char, origin: 'decoy' as const })),
  ]
  return shuffle(
    tiles.map((tile, index) => ({ ...tile, id: `t${index}` })),
    random,
  )
}

/** 将填入的字母还原为完整答案（自动补回短语中的空格） */
export function composeAnswer(layout: SlotWord[], filled: (string | null)[]): string {
  return layout
    .map((word) => filled.slice(word.start, word.start + word.length).map((char) => char ?? '').join(''))
    .join(' ')
}

/**
 * 关卡题型轮换：确保三种题型都在关卡中出现。
 * 没有图片的词条不能出「看图拼写」题——否则题面是空白，孩子无从作答，
 * 这类词改用听音与快速拼写两种题型。
 */
export function questionTypeFor(
  index: number,
  total: number,
  hasPicture = true,
): 'picture' | 'listen' | 'puzzle' {
  const cycle = hasPicture
    ? (['picture', 'listen', 'puzzle'] as const)
    : (['listen', 'puzzle'] as const)
  return cycle[index % Math.min(cycle.length, total)] ?? cycle[index % cycle.length]
}
