export interface CsvWord {
  word: string
  meaning: string
  phonetic?: string
}

export interface CsvParseResult {
  words: CsvWord[]
  errors: { line: number; message: string }[]
  duplicates: string[]
}

/** 支持的分隔符：逗号、制表符、分号 */
const DELIMITERS = [',', '\t', ';'] as const

/** 统计引号外出现的分隔符数量 */
function countOutsideQuotes(line: string, delimiter: string): number {
  let count = 0
  let inQuotes = false
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i += 1
        continue
      }
      inQuotes = !inQuotes
      continue
    }
    if (!inQuotes && char === delimiter) count += 1
  }
  return count
}

/**
 * 猜测分隔符：以首个非空行为准，取出现次数最多的那个。
 * 表头声明用分号、解析器却只认逗号，会让整表被当成一个单词——这里保持两者一致。
 */
function detectDelimiter(lines: string[]): string {
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    let best: string = DELIMITERS[0]
    let bestCount = 0
    for (const delimiter of DELIMITERS) {
      const count = countOutsideQuotes(line, delimiter)
      if (count > bestCount) {
        best = delimiter
        bestCount = count
      }
    }
    return best
  }
  return DELIMITERS[0]
}

/** 解析一行 CSV，支持引号包裹与转义引号 */
function splitLine(line: string, delimiter: string): string[] {
  const cells: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]
    if (inQuotes) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"'
        i += 1
      } else if (char === '"') {
        inQuotes = false
      } else {
        current += char
      }
    } else if (char === '"') {
      inQuotes = true
    } else if (char === delimiter) {
      cells.push(current)
      current = ''
    } else {
      current += char
    }
  }
  cells.push(current)
  return cells.map((cell) => cell.trim())
}

const WORD_PATTERN = /^[A-Za-z][A-Za-z\s'’-]*$/

/** 表头首列是 word / 单词 等说明文字时，整行跳过 */
function isHeaderRow(cells: string[]): boolean {
  const first = (cells[0] ?? '').trim().toLowerCase()
  return ['word', 'words', '单词', '英文', 'english'].includes(first)
}

/**
 * 校验并解析词表文本：word,meaning[,phonetic]
 *
 * - 自动去除 UTF-8 BOM（Excel 导出的 CSV 必带，否则首行会被当成单词而报错）
 * - 自动识别逗号 / 制表符 / 分号分隔符
 */
export function parseWordCsv(text: string): CsvParseResult {
  const words: CsvWord[] = []
  const errors: { line: number; message: string }[] = []
  const duplicates: string[] = []
  const seen = new Set<string>()

  const clean = text.replace(/^\uFEFF/, '')
  const rawLines = clean.split(/\r?\n/)
  const delimiter = detectDelimiter(rawLines)

  let firstContentSeen = false
  rawLines.forEach((raw, index) => {
    const line = raw.trim()
    if (!line) return
    const cells = splitLine(line, delimiter)
    // 表头：只认第一个非空行
    if (!firstContentSeen) {
      firstContentSeen = true
      if (isHeaderRow(cells)) return
    }

    const word = cells[0] ?? ''
    const meaning = cells[1] ?? ''
    const phonetic = cells[2] ?? ''

    if (!word) {
      errors.push({ line: index + 1, message: '缺少英文单词' })
      return
    }
    if (/\d/.test(word)) {
      // 拼写环节只能输入字母，含数字的单词无法作答，直接在导入阶段拦下
      errors.push({ line: index + 1, message: `单词不能包含数字：${word}` })
      return
    }
    if (!WORD_PATTERN.test(word)) {
      errors.push({ line: index + 1, message: `单词格式不正确：${word}` })
      return
    }
    if (!meaning) {
      errors.push({ line: index + 1, message: `缺少中文释义：${word}` })
      return
    }
    const key = word.toLowerCase().replace(/\s+/g, ' ').trim()
    if (seen.has(key)) {
      duplicates.push(word)
      return
    }
    seen.add(key)
    words.push({ word: word.trim(), meaning: meaning.trim(), phonetic: phonetic.trim() || undefined })
  })

  return { words, errors, duplicates }
}
