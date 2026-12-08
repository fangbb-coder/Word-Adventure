/**
 * 音节文本的公共工具：清洗、大小写还原、兜底拼音分割。
 * 这里的代码会进入浏览器包，不应引入对齐算法。
 */

const VOWEL_LETTERS = new Set(['a', 'e', 'i', 'o', 'u', 'y'])

export { VOWEL_LETTERS }

/** 可以按音节拆的清洁单词段（仅字母、撇号、连字符）。 */
export function isCleanSegment(text: string): boolean {
  // 先按查找表的口径统一撇号（弯撇号 U+2019 → '）再判断，
  // 否则含弯撇号的词条会被当成非清洁文本整体回退。
  return /^[A-Za-z'-]+$/.test(segmentKey(text))
}

/** 查找表的键：小写、拼句符统一。 */
export function segmentKey(text: string): string {
  return String(text).trim().toLowerCase().replace(/\u2019/g, "'")
}

/** 按原词的大小写恢复音节片段的大小写。 */
export function restoreCase(syllables: string[], original: string): string[] {
  const letters = String(original).replace(/[^A-Za-z]/g, '')
  if (!letters || !syllables.length) return syllables
  const isAllUpper = letters === letters.toUpperCase() && letters !== letters.toLowerCase()
  if (isAllUpper) return syllables.map((item) => item.toUpperCase())
  if (/^[A-Z]/.test(String(original).trim())) {
    const first = syllables[0]
    return [first.charAt(0).toUpperCase() + first.slice(1), ...syllables.slice(1)]
  }
  return syllables
}

const VOWEL_DIGRAPHS = new Set([
  'ai', 'ay', 'au', 'aw', 'ea', 'ee', 'ei', 'ew', 'ie', 'oa', 'oe', 'oi', 'oo', 'ou', 'ow', 'oy', 'ue', 'ui',
])

/** 元音组内可能存在两个音节核（拆音，如 idea 的 ea、radio 的 io）。 */
function splitVowelGroup(group: string[]): number[] {
  if (group.length === 1) return [0]
  if (group.length === 2) {
    const pair = group.join('')
    if (VOWEL_DIGRAPHS.has(pair)) return [0]
    const first = group[0]
    const second = group[1]
    if ((first === 'i' || first === 'u') && (second === 'a' || second === 'o')) return [0, 1]
  }
  return [0]
}

/** 没有发音资料时的兜底：按元音组切分。 */
export function fallbackSyllabify(word: string): string[] {
  const letters = segmentKey(word).split('').filter((ch) => /[a-z']/.test(ch))
  if (letters.length <= 1) return [word]
  const lower = segmentKey(word)
  const nuclei: number[] = []
  let index = 0
  while (index < letters.length) {
    if (!VOWEL_LETTERS.has(letters[index])) {
      index += 1
      continue
    }
    let end = index
    while (end < letters.length && VOWEL_LETTERS.has(letters[end])) end += 1
    const group = letters.slice(index, end)
    const silentFinalE =
      group.length === 1 &&
      group[0] === 'e' &&
      end === letters.length &&
      !lower.endsWith('le') &&
      !lower.endsWith('er')
    if (!silentFinalE) {
      for (const offset of splitVowelGroup(group)) nuclei.push(index + offset)
    }
    index = end
  }
  if (!nuclei.length) return [word]
  // 音节边界在元音核之后：两个元音之间的辅音跟随后一个音节
  const groups: string[] = []
  let cursor = 0
  for (let position = 0; position < nuclei.length; position += 1) {
    const isLast = position + 1 >= nuclei.length
    const end = isLast ? letters.length : nuclei[position] + 1
    groups.push(letters.slice(cursor, end).join(''))
    cursor = end
  }
  return groups
}
