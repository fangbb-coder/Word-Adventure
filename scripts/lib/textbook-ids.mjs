import crypto from 'node:crypto'

export function normalizeMeaning(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .toLowerCase()
}

export function canonicalWordKey(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z]/g, '')
}

export function entryBusinessKey(entry) {
  return [
    String(entry.unitKey ?? '').trim(),
    canonicalWordKey(entry.word),
    normalizeMeaning(entry.meaning),
  ].join('|')
}

function hashKey(key) {
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 12)
}

/**
 * 为一册教材分配稳定 ID。
 *
 * 旧词条按业务键复用 ID；同一业务键的完全重复行语义相同，可按页码优先匹配。
 * 新词若与其它释义共享 slug，则 ID 带业务键哈希，不再使用依赖顺序的 -2/-3。
 * reservedIds 包含旧册全部 ID 和已确认退役的历史 ID，避免旧进度被赋予另一个词。
 */
export function planBookIds(options) {
  const entries = options.entries || []
  const previousWords = options.previousWords || []
  const reservedIds = new Set(options.reservedIds || [])
  const slugOf = options.slugOf
  if (typeof slugOf !== 'function') throw new Error('planBookIds 需要 slugOf')

  const occurrences = new Map()
  const keyCounts = new Map()
  const slugKeys = new Map()
  const rows = entries.map((entry, index) => {
    const word = String(entry['英文'] ?? entry.word ?? '').trim()
    const meaning = String(entry['中文释义'] ?? entry.meaning ?? '')
    const unitKey = String(entry['单元标准名'] ?? entry.unitKey ?? '').trim()
    const page = String(entry['教材页码'] ?? entry.page ?? '')
    const key = entryBusinessKey({ unitKey, word, meaning })
    const base = slugOf(word)
    if (!base) throw new Error('无法为词头生成稳定 ID：' + JSON.stringify(word))
    keyCounts.set(key, (keyCounts.get(key) || 0) + 1)
    if (!slugKeys.has(base)) slugKeys.set(base, new Set())
    slugKeys.get(base).add(key)
    const occurrence = (occurrences.get(key) || 0) + 1
    occurrences.set(key, occurrence)
    return { index, source: entry, word, meaning, unitKey, page, key, base, occurrence }
  })

  const previousByKey = new Map()
  const allPreviousIds = new Set()
  for (const word of previousWords) {
    if (!word || typeof word.id !== 'string') continue
    allPreviousIds.add(word.id)
    reservedIds.add(word.id)
    const key = entryBusinessKey(word)
    if (!previousByKey.has(key)) previousByKey.set(key, [])
    previousByKey.get(key).push(word)
  }

  const usedOld = new Set()
  const assigned = new Set()
  const resultRows = []
  const added = []
  let reusedCount = 0

  for (const row of rows) {
    const candidates = (previousByKey.get(row.key) || []).filter((word) => !usedOld.has(word.id))
    let old = null
    if (candidates.length) {
      const samePage = candidates.filter((word) => String(word.page ?? '') === row.page)
      old = samePage[0] || candidates[0]
    }

    let id
    let reused = false
    if (old) {
      id = old.id
      usedOld.add(id)
      reused = true
      reusedCount++
    } else {
      const ambiguous = (slugKeys.get(row.base)?.size || 0) > 1 || keyCounts.get(row.key) > 1
      const suffix = hashKey(row.key)
      let preferred = row.base
      if (ambiguous) preferred += '-' + suffix
      if (keyCounts.get(row.key) > 1) preferred += '-' + row.occurrence

      id = preferred
      if (assigned.has(id) || reservedIds.has(id)) {
        const stable = row.base + '-' + suffix + (keyCounts.get(row.key) > 1 ? '-' + row.occurrence : '')
        id = stable
        let attempt = 1
        while (assigned.has(id) || reservedIds.has(id)) {
          attempt++
          id = stable + '-' + attempt
        }
      }
      added.push({ index: row.index, key: row.key, word: row.word, meaning: row.meaning, id })
    }

    if (assigned.has(id)) throw new Error('教材 ID 分配发生重复：' + id)
    assigned.add(id)
    resultRows.push({ ...row, id, reused })
  }

  const matchedPrevious = new Set(resultRows.filter((row) => row.reused).map((row) => row.id))
  const removed = previousWords
    .filter((word) => word && typeof word.id === 'string' && !matchedPrevious.has(word.id))
    .map((word) => ({
      id: word.id,
      key: entryBusinessKey(word),
      word: word.word,
      meaning: word.meaning,
      page: word.page ?? '',
    }))

  const duplicateGroups = []
  const byBase = new Map()
  for (const row of resultRows) {
    if (!byBase.has(row.base)) byBase.set(row.base, [])
    byBase.get(row.base).push(row)
  }
  for (const [base, group] of byBase) {
    const keys = new Set(group.map((row) => row.key))
    if (keys.size <= 1 && group.length <= 1) continue
    duplicateGroups.push({
      base,
      distinctMeanings: keys.size,
      rows: group.length,
      entries: group.map((row) => ({ id: row.id, key: row.key, page: row.page })),
    })
  }

  return {
    ids: resultRows.map((row) => row.id),
    idByEntry: new Map(resultRows.map((row) => [row.source, row.id])),
    rows: resultRows,
    reusedCount,
    added,
    removed,
    duplicateGroups,
    allPreviousIds: [...allPreviousIds],
  }
}
