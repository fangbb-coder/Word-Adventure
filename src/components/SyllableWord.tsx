import { useMemo, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import { SYLLABLES } from '../data/syllables'
import {
  getSyllableTable,
  isSyllableTableReady,
  subscribeSyllables,
  syllableGroupsFor,
} from '../services/syllables'

/** 音节配色循环：同一单词内相邻音节颜色不同，帮助孩子感受音节切分 */
export const SYLLABLE_COLORS = ['#4a63d8', '#d9702e', '#1d9c6d', '#b0447e', '#7a5af8']

interface SyllableWordProps {
  id: string
  word: string
  className?: string
  style?: CSSProperties
}

/**
 * 按音节着色的单词文本。
 * 学习卡片之外的所有单词展示都应使用它，保持音节颜色规则一致。
 * 音节表未就绪时先用手工校对的词表，再不行就直接显示原文，不阻塞渲染。
 */
export default function SyllableWord({ id, word, className = '', style }: SyllableWordProps) {
  const syllableTable = useSyncExternalStore(subscribeSyllables, getSyllableTable, getSyllableTable)

  const groups = useMemo(() => {
    if (!isSyllableTableReady()) return SYLLABLES[id] ?? [[word]]
    return syllableGroupsFor(word, syllableTable)
  }, [id, word, syllableTable])

  // 音节表异常时兜底显示原文
  if (groups.length === 0) {
    return (
      <span className={className} style={style}>
        {word}
      </span>
    )
  }

  let cursor = 0
  return (
    <span className={className} style={style}>
      {groups.map((group, groupIndex) => (
        <span
          key={groupIndex}
          className={groupIndex > 0 ? 'ml-1 inline-flex items-end' : 'inline-flex items-end'}
        >
          {group.map((syllable, syllableIndex) => {
            const color = SYLLABLE_COLORS[cursor % SYLLABLE_COLORS.length]
            cursor += 1
            return (
              <span key={syllableIndex} style={{ color }}>
                {syllable}
              </span>
            )
          })}
        </span>
      ))}
    </span>
  )
}
