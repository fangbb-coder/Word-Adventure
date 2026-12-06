export const VOWEL_PHONES = new Set([
  'AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY', 'OW', 'OY', 'UH', 'UW',
])

/** 长音/双元音：所在音节倾向开放式。 */
const FREE_VOWELS = new Set(['AA', 'AO', 'AW', 'AY', 'EY', 'IY', 'OW', 'OY', 'UW'])

/** 取音素本体（去掉重音数字）。 */
export function basePhone(phone: string): string {
  return phone.replace(/\d+$/, '')
}

export function isVowelPhone(phone: string): boolean {
  return VOWEL_PHONES.has(basePhone(phone))
}

/**
 * 卷舌元音（元音 + ER）是否与前一个元音合并成同一个音节。
 *
 * 例如 fire / our / tired 的卷舌音只是前一个音节的尾音；
 * 而 player / teacher 的 -er 后缀是独立音节。
 */
function mergesRColored(phones: string[], index: number, word: string): boolean {
  if (index !== phones.length - 1) return true
  const lower = word.toLowerCase()
  return lower.endsWith('ire') || lower.endsWith('our')
}

/** 音节数：元音音素个数，卷舌元音按上面的规则合并。 */
export function countSyllables(phones: string[], word = ''): number {
  let count = 0
  for (let index = 0; index < phones.length; index += 1) {
    const phone = phones[index]
    if (!isVowelPhone(phone)) continue
    if (basePhone(phone) === 'ER' && index > 0 && isVowelPhone(phones[index - 1])) {
      if (mergesRColored(phones, index, word)) continue
    }
    count += 1
  }
  return count
}

/** 解析 cmudict 文本：词 -> 发音列表（第一个为主发音）。 */
export function parseCmudict(text: string): Map<string, string[][]> {
  const dict = new Map<string, string[][]>()
  for (const line of text.split(/\r?\n/)) {
    const match = /^([A-Za-z'.-]+)\s+(.*)$/.exec(line)
    if (!match) continue
    const key = match[1].toLowerCase()
    const phones = match[2].trim().split(/\s+/)
    const list = dict.get(key)
    if (!list) dict.set(key, [phones])
    else if (!list.some((item) => item.join(' ') === phones.join(' '))) list.push(phones)
  }
  return dict
}

interface Token {
  text: string
  phones: string[][]
  silent: boolean
}

const LETTER_PHONES: Record<string, string[][]> = {
  a: [['AA'], ['AE'], ['AH'], ['AY'], ['AW'], ['EH'], ['ER'], ['EY'], ['IH'], ['IY'], ['OW'], ['UH'], ['AO']],
  e: [['EH'], ['EY'], ['IY'], ['AH'], ['ER'], ['AE'], ['AA'], ['OW'], ['UH'], ['IH']],
  i: [['IH'], ['IY'], ['AY'], ['AH'], ['ER'], ['AA'], ['OW']],
  o: [['AA'], ['AO'], ['OW'], ['AH'], ['OY'], ['ER'], ['UH'], ['EY'], ['IH'], ['UW'], ['AW']],
  u: [['UH'], ['UW'], ['AH'], ['ER'], ['AA'], ['IH'], ['IY']],
  y: [['IH'], ['IY'], ['AY'], ['AH'], ['Y'], ['ER']],
  b: [['B']], c: [['K'], ['S'], ['SH']], d: [['D'], ['T'], ['JH']], f: [['F'], ['V']], g: [['G'], ['JH']],
  h: [['HH']], j: [['JH']], k: [['K'], ['T']], l: [['L']], m: [['M']], n: [['N']], p: [['P']],
  q: [['K']], r: [['R']], s: [['S'], ['Z'], ['SH'], ['ZH']], t: [['T'], ['D']], v: [['V']], w: [['W']],
  x: [['K', 'S'], ['G', 'Z']], z: [['Z'], ['S']],
}

const DIGRAPHS: Record<string, string[][]> = {
  tch: [['CH']], dge: [['JH']], sci: [['S']],
  tion: [['SH', 'AH', 'N']], sion: [['ZH', 'AH', 'N']],
  ture: [['CH', 'ER']], sure: [['ZH', 'ER']],
  th: [['TH'], ['DH']], sh: [['SH']], ch: [['CH']], ph: [['F']], wh: [['W']],
  ck: [['K']], ng: [['NG'], ['NG', 'G']], nk: [['NG', 'K']], nc: [['NG', 'K']],
  ew: [['UW'], ['Y', 'UW']], ie: [['Y', 'UW']],
  ti: [['CH'], ['SH']], ci: [['SH']],
  qu: [['K', 'W']], kn: [['N']], wr: [['R']], gh: [['G'], ['F']],
  mb: [['M']], mn: [['M']], ps: [['S']], x: [['K', 'S']],
  spl: [['S', 'P', 'L']], spr: [['S', 'P', 'R']], str: [['S', 'T', 'R']],
  scr: [['S', 'K', 'R']], squ: [['S', 'K', 'W']],
  thr: [['TH', 'R']], shr: [['SH', 'R']], chr: [['K', 'R']],
}

const ENDINGS: Record<string, string[][]> = {
  les: [['AH', 'L', 'Z']], le: [['AH', 'L']], ers: [['ER', 'Z']], er: [['ER']],
}

const VOWEL_LETTERS = new Set(['a', 'e', 'i', 'o', 'u', 'y'])

export function isConsonant(letter: string): boolean {
  return /[bcdfghjklmnpqrstvwxz]/.test(letter)
}

/** 候选切分单元：在给定位置可能切出的字符串。 */
function tokensAt(letters: string[], index: number): Token[] {
  const rest = letters.slice(index)
  const joined = rest.join('')
  const out: Token[] = []
  // 词尾 -le / -er：各自构成一个音节，后面可能再紧跟一个不发音的 s
  for (const ending of ['les', 'ers', 'le', 'er']) {
    if (!joined.startsWith(ending)) continue
    const tail = joined.slice(ending.length)
    if (tail !== '' && tail !== 's' && tail !== 'es') continue
    out.push({ text: ending, phones: ENDINGS[ending], silent: false })
  }
  // 多字母组合（长的优先）
  for (const key of Object.keys(DIGRAPHS).sort((a, b) => b.length - a.length)) {
    if (!joined.startsWith(key)) continue
    out.push({ text: key, phones: DIGRAPHS[key], silent: key === 'gh' })
  }
  // 单个字母
  const letter = letters[index]
  const alternatives = LETTER_PHONES[letter] ?? []
  for (const phone of alternatives) out.push({ text: letter, phones: [phone], silent: false })
  if (VOWEL_LETTERS.has(letter)) {
    // 滑音 + 元音，例如 union 的 u -> [Y, UW]
    for (const phone of alternatives) {
      if (phone[0] === 'AA' || phone[0] === 'AE' || phone[0] === 'IY') continue
      out.push({ text: letter, phones: [['Y', phone[0]], ['W', phone[0]]], silent: false })
    }
  }
  // 不发音的字母（拼写惯例，例如 make 的 e、together 的 t）
  out.push({ text: letter, phones: [], silent: true })
  return out
}

export interface Alignment {
  /** 每个字母对应的音素序列（空数组 = 不发音） */
  letterPhones: string[][]
  /** 每个音素对应的字母下标 */
  phoneLetter: number[]
  /** 以该字母开始的切分单元的结束位置（不包含） */
  tokenEnd: number[]
  /** 该字母所在单元是否不发音 */
  letterSilent: boolean[]
}

/** 把字母对齐到给定音素序列。返回 null 表示无法完整对齐。 */
export function alignLetters(letters: string[], phones: string[]): Alignment | null {
  const targets = phones.map(basePhone)
  const n = letters.length
  const m = targets.length
  const best = new Map<string, { score: number; prev: string | null }>()
  best.set('0,0', { score: 0, prev: null })
  let frontier = ['0,0']
  while (frontier.length) {
    const nextFrontier = new Set<string>()
    for (const key of frontier) {
      const [iRaw, jRaw] = key.split(',')
      const i = Number(iRaw)
      const j = Number(jRaw)
      const cell = best.get(key)
      if (!cell || i >= n) continue
      for (const token of tokensAt(letters, i)) {
        const nextI = i + token.text.length
        if (nextI > n) continue
        const options: { phones: string[]; silent: boolean }[] = []
        for (const option of token.phones) options.push({ phones: option, silent: false })
        if (token.silent) options.push({ phones: [], silent: true })
        for (const option of options) {
          const nextJ = j + option.phones.length
          if (nextJ > m) continue
          let matched = true
          for (let k = 0; k < option.phones.length; k += 1) {
            if (targets[j + k] !== option.phones[k]) {
              matched = false
              break
            }
          }
          if (!matched) continue
          const gained = option.silent
            ? (VOWEL_LETTERS.has(token.text[0]) ? -5 : -9)
            : 10 * token.text.length - 1
          const nextKey = nextI + ',' + nextJ
          const score = cell.score + gained
          const existing = best.get(nextKey)
          if (!existing || score > existing.score) {
            best.set(nextKey, { score, prev: key })
            nextFrontier.add(nextKey)
          }
        }
      }
    }
    frontier = [...nextFrontier]
  }
  const endKey = n + ',' + m
  if (!best.has(endKey)) return null
  const letterPhones: string[][] = new Array(n)
  for (let i = 0; i < n; i += 1) letterPhones[i] = []
  const phoneLetter: number[] = new Array(m).fill(-1)
  const tokenEnd: number[] = new Array(n)
  for (let i = 0; i < n; i += 1) tokenEnd[i] = i + 1
  const letterSilent: boolean[] = new Array(n).fill(false)
  let cursor = endKey
  while (cursor !== '0,0') {
    const cell = best.get(cursor)
    if (!cell || !cell.prev) return null
    const [iRaw, jRaw] = cursor.split(',')
    const [prevIRaw, prevJRaw] = cell.prev.split(',')
    const i = Number(iRaw)
    const j = Number(jRaw)
    const prevI = Number(prevIRaw)
    const prevJ = Number(prevJRaw)
    const used = targets.slice(prevJ, j)
    letterPhones[prevI] = used
    tokenEnd[prevI] = i
    for (let k = prevI; k < i; k += 1) letterSilent[k] = used.length === 0
    for (let k = prevJ; k < j; k += 1) phoneLetter[k] = prevI
    cursor = cell.prev
  }
  return { letterPhones, phoneLetter, tokenEnd, letterSilent }
}

/** 合法的英语音节首音二、音节尾音二（正字法）。 */
const LEGAL_ONSETS = new Set([
  'bl', 'br', 'cl', 'cr', 'dr', 'dw', 'fl', 'fr', 'gl', 'gr', 'kl', 'kr', 'pl', 'pr',
  'qu', 'sc', 'sh', 'sk', 'sl', 'sm', 'sn', 'sp', 'st', 'sw', 'th', 'ch', 'ph', 'wh',
  'tr', 'tw', 'chr', 'shr', 'thr',
  'spl', 'spr', 'str', 'scr', 'squ', 'sch', 'chr', 'phr',
])

function isLegalOnset(text: string): boolean {
  if (text.length === 1) return isConsonant(text)
  return LEGAL_ONSETS.has(text)
}

interface Nucleus {
  start: number
  end: number
  phone: string
  /** 核心音素在发音序列中的位置 */
  phoneIndex: number
}

/** 找出音节核：每个元音音素对应一个字母片段。 */
function findNuclei(alignment: Alignment, phones: string[]): Nucleus[] {
  const nuclei: Nucleus[] = []
  for (let p = 0; p < phones.length; p += 1) {
    if (!isVowelPhone(phones[p])) continue
    const letter = alignment.phoneLetter[p]
    if (letter < 0) continue
    const end = alignment.tokenEnd[letter]
    const previous = nuclei[nuclei.length - 1]
    if (previous && previous.end > letter) {
      previous.end = Math.max(previous.end, end)
      continue
    }
    nuclei.push({ start: letter, end, phone: phones[p], phoneIndex: p })
  }
  return nuclei
}

/** 前一音节是否为闭音节（重读且短元音）。 */
function isClosedSyllable(nucleus: Nucleus): boolean {
  const stress = nucleus.phone.replace(/[^0-9]/g, '')
  if (stress !== '1') return false
  return !FREE_VOWELS.has(basePhone(nucleus.phone))
}

/** 最长的合法音节首音二后缀。 */
function longestOnsetSuffix(gap: string[]): number {
  for (let size = Math.min(3, gap.length); size >= 1; size -= 1) {
    const candidate = gap.slice(gap.length - size)
    if (candidate[0] === 's' || candidate[0] === 'z') {
      if (candidate.length > 1 && isConsonant(candidate[1])) continue
    }
    if (isLegalOnset(candidate.join(''))) return size
  }
  return 0
}

export interface SyllableResult {
  groups: string[]
  confident: boolean
}

/** 按发音把单词切成音节；每个片段拼起来与原词一致。 */
export function syllabifyWord(word: string, phones: string[]): SyllableResult | null {
  const letters = word.toLowerCase().split('').filter((ch) => /[a-z']/.test(ch))
  if (!letters.length) return null
  const alignment = alignLetters(letters, phones)
  if (!alignment) return null
  const raw = findNuclei(alignment, phones)
  if (!raw.length) return null
  // 卷舌元音与前一个元音合并为同一个音节
  const nuclei: Nucleus[] = []
  for (const nucleus of raw) {
    const previous = nuclei[nuclei.length - 1]
    const isRColored =
      basePhone(nucleus.phone) === 'ER' &&
      nucleus.phoneIndex > 0 &&
      isVowelPhone(phones[nucleus.phoneIndex - 1])
    if (isRColored && previous && mergesRColored(phones, nucleus.phoneIndex, word)) {
      previous.end = Math.max(previous.end, nucleus.end)
      continue
    }
    nuclei.push(nucleus)
  }
  const groups = buildGroups(letters, alignment, nuclei)
  if (!groups) return null
  return { groups, confident: true }
}

/** 根据音节核计算字母分割。 */
function buildGroups(
  letters: string[],
  alignment: Alignment,
  nuclei: Nucleus[],
): string[] | null {
  const groups: string[] = []
  let cursor = 0
  for (let index = 0; index < nuclei.length; index += 1) {
    const nucleus = nuclei[index]
    let end: number
    if (index + 1 < nuclei.length) {
      const boundary = boundaryBetween(letters, alignment, nucleus, nuclei[index + 1])
      if (boundary <= cursor || boundary > nuclei[index + 1].start) return null
      end = boundary
    } else {
      end = letters.length
    }
    groups.push(letters.slice(cursor, end).join(''))
    cursor = end
  }
  if (cursor !== letters.length) return null
  return groups
}

/** 两个音节核之间的字母边界位置。 */
function boundaryBetween(
  letters: string[],
  alignment: Alignment,
  current: Nucleus,
  next: Nucleus,
): number {
  let gapStart = current.end
  const gapEnd = next.start
  // 直接跟在音节核后面的不发音字母归属本音节
  while (gapStart < gapEnd && alignment.letterSilent[gapStart]) gapStart += 1
  if (gapEnd <= gapStart) return gapStart
  const gap = letters.slice(gapStart, gapEnd)
  const onsetSize = longestOnsetSuffix(gap)
  let onsetLength = onsetSize
  if (onsetSize === gap.length && isClosedSyllable(current)) onsetLength = 0
  // 首音二之前的不发音字母归入下一音节
  let onsetStart = gapEnd - onsetLength
  while (onsetStart > gapStart && alignment.letterSilent[onsetStart - 1]) {
    onsetStart -= 1
  }
  // 尾音区里最后一个真正发音的辅音字母
  let boundary = onsetStart
  for (let index = gapStart; index < onsetStart; index += 1) {
    if (!alignment.letterSilent[index] && isConsonant(letters[index])) {
      boundary = index + 1
    }
  }
  return boundary
}

export { fallbackSyllabify } from './syllableText.ts'

export { FREE_VOWELS, VOWEL_LETTERS }
