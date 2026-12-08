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

const WORD_PATTERN = /^[A-Za-z][A-Za-z\s'’-]*$/

/** 表头首列是 word / 单词 等说明文字时，整行跳过 */
function isHeaderRow(cells: string[]): boolean {
  const first = (cells[0] ?? '').trim().toLowerCase()
  return ['word', 'words', '单词', '英文', 'english'].includes(first)
}

interface CsvRecord {
  cells: string[]
  /** 记录起始行号（从 1 开始） */
  line: number
  /** 引号到文本结束都没有闭合 */
  unterminated: boolean
}

/**
 * 把整份文本切成记录（逐字符状态机）。
 * 支持：CRLF / LF、引号内的换行、"" 转义引号；
 * 引号未闭合时保留记录并标记 unterminated，由调用方给出行号报错。
 */
function parseRecords(text: string, delimiter: string): CsvRecord[] {
  const records: CsvRecord[] = []
  let cells: string[] = []
  let current = ''
  let inQuotes = false
  let line = 1
  let recordLine = 1
  let started = false

  const pushRecord = (unterminated: boolean) => {
    cells.push(current)
    const trimmed = cells.map((cell) => cell.trim())
    // 整行为空（含只有空白）时不产生记录，与旧实现跳过空行一致
    if (trimmed.length > 1 || trimmed[0] !== '') {
      records.push({ cells: trimmed, line: recordLine, unterminated })
    }
    cells = []
    current = ''
    started = false
  }

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (!started) {
      recordLine = line
      started = true
    }
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          current += '"'
          index += 1
        } else {
          inQuotes = false
        }
      } else {
        if (char === '\n') line += 1
        current += char
      }
      continue
    }
    if (char === '"') {
      inQuotes = true
      continue
    }
    if (char === delimiter) {
      cells.push(current)
      current = ''
      continue
    }
    if (char === '\r' || char === '\n') {
      if (char === '\r' && text[index + 1] === '\n') index += 1
      pushRecord(false)
      line += 1
      continue
    }
    current += char
  }
  if (started || cells.length > 0 || current !== '') pushRecord(inQuotes)
  return records
}

/**
 * 校验并解析词表文本：word,meaning[,phonetic]
 *
 * - 自动去除 UTF-8 BOM（Excel 导出的 CSV 必带，否则首行会被当成单词而报错）
 * - 自动识别逗号 / 制表符 / 分号分隔符
 * - 引号内允许换行与逗号；引号未闭合、列数超出 3 列都会给出行号报错
 */
export function parseWordCsv(text: string): CsvParseResult {
  const words: CsvWord[] = []
  const errors: { line: number; message: string }[] = []
  const duplicates: string[] = []
  const seen = new Set<string>()

  const clean = text.replace(/^\uFEFF/, '')
  const delimiter = detectDelimiter(clean.split(/\r?\n/))
  const records = parseRecords(clean, delimiter)

  let firstContentSeen = false
  for (const record of records) {
    if (record.unterminated) {
      errors.push({ line: record.line, message: '引号没有闭合，请检查这一行的引号' })
      continue
    }
    // 表头：只认第一个非空记录
    if (!firstContentSeen) {
      firstContentSeen = true
      if (isHeaderRow(record.cells)) continue
    }

    if (record.cells.length > 3) {
      errors.push({
        line: record.line,
        message: `列数超出 3 列（word,meaning,phonetic）：这一行有 ${record.cells.length} 列，请检查分隔符`,
      })
      continue
    }

    const word = record.cells[0] ?? ''
    const meaning = record.cells[1] ?? ''
    const phonetic = record.cells[2] ?? ''

    if (!word) {
      errors.push({ line: record.line, message: '缺少英文单词' })
      continue
    }
    if (/\d/.test(word)) {
      // 拼写环节只能输入字母，含数字的单词无法作答，直接在导入阶段拦下
      errors.push({ line: record.line, message: `单词不能包含数字：${word}` })
      continue
    }
    if (!WORD_PATTERN.test(word)) {
      errors.push({ line: record.line, message: `单词格式不正确：${word}` })
      continue
    }
    if (!meaning) {
      errors.push({ line: record.line, message: `缺少中文释义：${word}` })
      continue
    }
    const key = word.toLowerCase().replace(/\s+/g, ' ').trim()
    if (seen.has(key)) {
      duplicates.push(word)
      continue
    }
    seen.add(key)
    words.push({ word: word.trim(), meaning: meaning.trim(), phonetic: phonetic.trim() || undefined })
  }

  return { words, errors, duplicates }
}
