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

/** 加载音节表；成功结果只加载一次，失败结果不缓存，下次调用可以重试。 */
export function loadSyllables(): Promise<SyllableTable> {
  if (pending) return pending
  const task = (async () => {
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
  pending = task
  void task.then((result) => {
    // 网络失败或服务端异常时不要把空表钉死，否则本页面生命周期内再也拉不到音节表
    if (pending === task && Object.keys(result).length === 0) pending = null
  })
  return task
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

/**
 * 还原原词的撇号写法：查找表里统一存直撇号，
 * 原词用弯撇号时输出也要用弯撇号，否则界面上撇号会悄悄变样。
 */
function applyApostropheStyle(syllables: string[], original: string): string[] {
  if (!original.includes('\u2019')) return syllables
  return syllables.map((item) => item.replace(/'/g, '\u2019'))
}

function groupsForPart(part: string, source: SyllableTable): string[][] {
  const whole = source[segmentKey(part)]
  // 两边都按查找表口径归一（大小写 + 弯撇号）后再比，避免撇号写法不同导致整词命中失败
  if (whole && whole.length && segmentKey(whole.join('')) === segmentKey(part)) {
    return [applyApostropheStyle(restoreCase(whole, part), part)]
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
    groups.push(applyApostropheStyle(restoreCase(syllables, chunk), chunk))
  }
  return groups
}
