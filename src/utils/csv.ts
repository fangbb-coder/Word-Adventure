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

/** 解析一行 CSV，支持逗号/制表符分隔与双引号包裹 */
function splitLine(line: string): string[] {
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
    } else if (char === ',' || char === '\t') {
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

/** 校验并解析词表文本：word,meaning[,phonetic] */
export function parseWordCsv(text: string): CsvParseResult {
  const words: CsvWord[] = []
  const errors: { line: number; message: string }[] = []
  const duplicates: string[] = []
  const seen = new Set<string>()

  const lines = text.split(/\r?\n/)
  lines.forEach((raw, index) => {
    const line = raw.trim()
    if (!line) return
    // 跳过表头
    if (index === 0 && /^"?word"?\s*[,;\t]/i.test(line)) return
    const cells = splitLine(line)
    const word = cells[0] ?? ''
    const meaning = cells[1] ?? ''
    const phonetic = cells[2] ?? ''

    if (!word) {
      errors.push({ line: index + 1, message: '缺少英文单词' })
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
