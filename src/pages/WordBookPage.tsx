import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { EmptyState, PageShell, TopBar, WordArt } from '../components/Common'
import LandscapeKeyboard, { SystemKeyboardSwitch } from '../components/LandscapeKeyboard'
import SyllableWord from '../components/SyllableWord'
import { isReviewTarget } from '../services/review'
import { speakWord } from '../services/speech'
import { useGame } from '../store/gameStore'
import { useTextbook } from '../store/textbookStore'
import { useTextInputKeyboard } from '../utils/orientation'
import type { WordEntry } from '../types'

type Filter = 'all' | 'wrong' | 'mastered' | 'due'

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'due', label: '待复习' },
  { key: 'wrong', label: '错词本' },
  { key: 'mastered', label: '已掌握' },
]

export default function WordBookPage() {
  const game = useGame()
  const textbook = useTextbook((state) => state.textbook)
  // 横屏禁用系统输入法，改用应用内键盘（伪横屏下系统键盘不会旋转）
  const { landscape, virtualKeyboard, systemKeyboard, setSystemKeyboard } = useTextInputKeyboard()
  const [params, setParams] = useSearchParams()
  // 筛选条件以 URL 为唯一来源：浏览器前进/后退、直接分享链接都能得到同一界面
  const rawFilter = params.get('filter')
  const filter: Filter = FILTERS.some((item) => item.key === rawFilter)
    ? (rawFilter as Filter)
    : 'all'
  const [unit, setUnit] = useState<number>(0)
  const [query, setQuery] = useState('')

  const allWords: WordEntry[] = useMemo(
    () => [
      ...textbook.words,
      ...game.customBooks.flatMap((book) =>
        book.words.map((item) => ({
          id: item.id,
          word: item.word,
          meaning: item.meaning,
          phonetic: item.phonetic ?? '',
          unit: 0,
          levelId: 0,
          category: '自定义',
          emoji: '✏️',
          difficulty: 2,
        })),
      ),
    ],
    [textbook.words, game.customBooks],
  )

  const filtered = allWords.filter((word) => {
    const progress = game.wordProgress[word.id]
    // 与首页同一口径：艾宾浩斯到期 + 曾经答错过
    const due = isReviewTarget(progress)
    if (filter === 'wrong' && !game.wrongBook.includes(word.id)) return false
    if (filter === 'due' && !due) return false
    if (filter === 'mastered' && (progress?.masteryLevel ?? 0) < 3) return false
    if (unit > 0 && word.unit !== unit) return false
    if (query.trim()) {
      const keyword = query.trim().toLowerCase()
      if (!word.word.toLowerCase().includes(keyword) && !word.meaning.includes(query.trim())) return false
    }
    return true
  })

  function changeFilter(next: Filter) {
    if (next === 'all') setParams({})
    else setParams({ filter: next })
  }

  return (
    <PageShell>
      <TopBar title="单词图鉴" />

      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        readOnly={virtualKeyboard}
        placeholder="搜索英文或中文"
        className="mb-3 h-11 w-full rounded-2xl border border-white bg-white/85 px-4 text-sm font-bold outline-none focus:border-[var(--color-primary)]"
      />
      {landscape && (
  <SystemKeyboardSwitch enabled={systemKeyboard} onChange={setSystemKeyboard} />
)}
{virtualKeyboard && (
        <div className="mb-3 max-w-lg">
          <LandscapeKeyboard
            onKey={(key) => setQuery((prev) => prev + key)}
            onDelete={() => setQuery((prev) => prev.slice(0, -1))}
          />
        </div>
      )}

      <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => changeFilter(item.key)}
            className={`h-9 shrink-0 rounded-full px-4 text-xs font-extrabold ${
              filter === item.key
                ? 'bg-[var(--color-primary)] text-white'
                : 'bg-white/80 text-[var(--color-ink-soft)]'
            }`}
          >
            {item.label}
            {item.key === 'wrong' && game.wrongBook.length > 0 ? ` ${game.wrongBook.length}` : ''}
          </button>
        ))}
      </div>

      <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setUnit(0)}
          className={`h-8 shrink-0 rounded-full px-3 text-[11px] font-bold ${
            unit === 0
              ? 'bg-[var(--color-primary-deep)] text-white'
              : 'bg-white/80 text-[var(--color-ink-soft)]'
          }`}
        >
          全部册内
        </button>
        {textbook.units.map((item) => (
          <button
            key={item.unit}
            type="button"
            onClick={() => setUnit(item.unit)}
            className={`h-8 shrink-0 rounded-full px-3 text-[11px] font-bold ${
              unit === item.unit
                ? 'bg-[var(--color-primary-deep)] text-white'
                : 'bg-white/80 text-[var(--color-ink-soft)]'
            }`}
          >
            {item.name}
          </button>
        ))}
      </div>

      <p className="mb-2 text-xs text-[var(--color-ink-soft)]">共 {filtered.length} 个词</p>

      {filtered.length === 0 ? (
        <EmptyState icon="🔍" title="没有符合条件的单词" hint="换个筛选条件试试" />
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {filtered.map((word) => {
            const progress = game.wordProgress[word.id]
            const mastery = progress?.masteryLevel ?? 0
            const level = textbook.levels.find((item) => item.id === word.levelId)
            return (
              <div key={word.id} className="card flex items-center gap-3 px-4 py-3">
                <div className="grid h-12 w-12 shrink-0 place-items-center">
                  <WordArt word={word} className="h-11 w-11" emojiClass="text-3xl" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-extrabold">
                    <SyllableWord id={word.id} word={word.word} />
                  </p>
                  {word.phonetic && <p className="truncate text-xs text-[var(--color-ink-soft)]">{word.phonetic}</p>}
                  <p className="truncate text-xs">{word.meaning}</p>
                  <p className="mt-0.5 text-[10px] text-[var(--color-ink-soft)]">
                    {level ? `${level.title} · Unit ${word.unit}` : '自定义词表'}
                    {game.wrongBook.includes(word.id) ? ' · 错词本' : ''}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <button
                    type="button"
                    aria-label={`播放 ${word.word}`}
                    onClick={() => void speakWord(word.word, word.id, 0.85, word.audio)}
                    className="btn-soft h-9 w-9 rounded-full"
                  >
                    🔊
                  </button>
                  <span className="flex gap-0.5" aria-label={`掌握度 ${mastery}`}>
                    {[1, 2, 3, 4].map((dot) => (
                      <span
                        key={dot}
                        className={`h-1.5 w-1.5 rounded-full ${
                          dot <= mastery ? 'bg-[var(--color-mint)]' : 'bg-[#d9d5ea]'
                        }`}
                      />
                    ))}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="mt-5 text-center">
        <Link to="/map" className="btn-soft h-12 w-full">
          去冒险地图练习
        </Link>
      </div>
    </PageShell>
  )
}
