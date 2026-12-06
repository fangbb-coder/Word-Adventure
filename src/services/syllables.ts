/**
 * 音节表服务：按需拉取 /data/syllables.json，并按单词拼音节。
 *
 * 数据由 scripts/build-syllables.mjs 生成：CMU 发音词典 + 英语音节结构规则。
 */
import { fallbackSyllabify, isCleanSegment, restoreCase, segmentKey } from '../data/syllableText'

export type SyllableTable = Record<string, string[]>

const EMPTY: SyllableTable = {}

let table: SyllableTable | null = null
let pending: Promise<SyllableTable> | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

/** 订阅音节表；首次订阅时开始拉取。 */
export function subscribeSyllables(listener: () => void): () => void {
  listeners.add(listener)
  void loadSyllables()
  return () => {
    listeners.delete(listener)
  }
}

/** 当前音节表（未加载时为空）。 */
export function getSyllableTable(): SyllableTable {
  return table ?? EMPTY
}

/** 音节表是否已就绪。 */
export function isSyllableTableReady(): boolean {
  return table !== null && Object.keys(table).length > 0
}

/** 加载音节表（只执行一次）。 */
export function loadSyllables(): Promise<SyllableTable> {
  if (pending) return pending
  pending = (async () => {
    try {
      const response = await fetch('/data/syllables.json')
      if (!response.ok) return EMPTY
      const payload = (await response.json()) as { words?: SyllableTable }
      const words = payload && payload.words ? payload.words : EMPTY
      table = words
      emit()
      return words
    } catch {
      return EMPTY
    }
  })()
  return pending
}

/** 把词条文本拆成音节分组（每个单词一组）。 */
export function syllableGroupsFor(text: string, source: SyllableTable = getSyllableTable()): string[][] {
  const trimmed = String(text ?? '').trim()
  if (!trimmed) return []
  const parts = trimmed.split(/\s+/).filter(Boolean)
  // 含注释、句子等非清洁文本整体当一组
  if (!parts.every(isCleanSegment)) return [[trimmed]]
  const groups: string[][] = []
  for (const part of parts) groups.push(...groupsForPart(part, source))
  return groups
}

function groupsForPart(part: string, source: SyllableTable): string[][] {
  const whole = source[segmentKey(part)]
  if (whole && whole.length && whole.join('').toLowerCase() === part.toLowerCase()) {
    return [restoreCase(whole, part)]
  }
  const chunks = part.split('-')
  const groups: string[][] = []
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index]
    const key = segmentKey(chunk)
    const stored = source[key]
    const syllables = stored && stored.length ? stored : fallbackSyllabify(chunk).map((item) => item.toLowerCase())
    if (index > 0 && groups.length) {
      const last = groups[groups.length - 1]
      last[last.length - 1] += '-'
    }
    groups.push(restoreCase(syllables, chunk))
  }
  return groups
}
