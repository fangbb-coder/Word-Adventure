import { useEffect, useMemo, useState } from 'react'
import type { TextbookMeta } from '../types'
import { GRADES, VOLUMES } from '../data/textbooks'
import { filterTextbooks, loadTextbookIndex } from '../services/textbook'

/**
 * 教材选择面板：年级 → 上下册 → 教材三级选择。
 * 选中教材后展示封面与编辑信息，并让家长选择从哪个单元开始学。
 * 确认后回调（book + 起始单元）。
 */
export default function TextbookPicker({
  currentId,
  currentStartUnit,
  onConfirm,
  busy,
  locked,
}: {
  currentId: string
  currentStartUnit: number
  onConfirm: (book: TextbookMeta, startUnit: number) => void
  busy?: boolean
  /** 教材锁定：只能查看当前教材，不能切换 */
  locked?: boolean
}) {
  const [books, setBooks] = useState<TextbookMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [grade, setGrade] = useState('')
  const [volume, setVolume] = useState('')
  const [selected, setSelected] = useState<TextbookMeta | null>(null)
  const [startUnit, setStartUnit] = useState(1)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    let active = true
    loadTextbookIndex()
      .then((index) => {
        if (!active) return
        setBooks(index)
        setLoading(false)
        // 默认定位到当前教材所在的年级与册次
        const current = index.find((book) => book.id === currentId)
        if (current) {
          setGrade(current.grade)
          setVolume(current.volume)
          setSelected(current)
          setStartUnit(currentStartUnit)
        }
      })
      .catch((error: unknown) => {
        if (!active) return
        setLoading(false)
        setLoadError(error instanceof Error ? error.message : '教材列表加载失败')
      })
    return () => {
      active = false
    }
  }, [currentId, currentStartUnit])

  const gradeList = useMemo(() => {
    const set = new Set(books.map((book) => book.grade))
    return GRADES.filter((item) => set.has(item))
  }, [books])

  const candidates = useMemo(
    () => (grade && volume ? filterTextbooks(books, grade, volume) : []),
    [books, grade, volume],
  )

  function pickGrade(next: string) {
    setGrade(next)
    // 年级变化后若当前册次在新年级里没有教材，自动落到该年级第一册
    if (volume && !books.some((book) => book.grade === next && book.volume === volume)) {
      const first = books.find((book) => book.grade === next)
      setVolume(first?.volume ?? '')
    }
    setSelected(null)
  }

  function pickVolume(next: string) {
    setVolume(next)
    setSelected(null)
  }

  function pickBook(book: TextbookMeta) {
    setSelected(book)
    setStartUnit(1)
    setConfirming(false)
  }

  if (loading) {
    return (
      <section className="card px-5 py-4">
        <h2 className="text-sm font-extrabold">选择教材</h2>
        <p className="mt-2 text-xs text-[var(--color-ink-soft)]">正在加载教材列表…</p>
      </section>
    )
  }

  if (loadError) {
    return (
      <section className="card px-5 py-4">
        <h2 className="text-sm font-extrabold">选择教材</h2>
        <p className="mt-2 text-xs font-bold text-[#c0392b]">{loadError}</p>
      </section>
    )
  }

  // 教材锁定：只展示当前教材信息，不提供切换入口
  if (locked) {
    const current = books.find((book) => book.id === currentId)
    if (!current) {
      return (
        <section className="card px-5 py-4">
          <h2 className="text-sm font-extrabold">当前教材</h2>
          <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
            该账号的教材已固定，不可切换。
          </p>
        </section>
      )
    }
    return (
      <section className="card px-5 py-4">
        <h2 className="text-sm font-extrabold">当前教材</h2>
        <div className="mt-3 flex gap-3 rounded-2xl bg-white/70 p-3">
          {current.cover ? (
            <img
              src={current.cover}
              alt={current.version + ' 封面'}
              className="h-24 w-18 shrink-0 rounded-lg object-cover"
            />
          ) : null}
          <div className="min-w-0 flex-1 text-xs">
            <p className="text-sm font-extrabold">{current.version}</p>
            <p className="mt-1 text-[var(--color-ink-soft)]">出版社：{current.publisher}</p>
            <p className="text-[var(--color-ink-soft)]">编辑主编：{current.editor}</p>
            <p className="text-[var(--color-ink-soft)]">教材年度：{current.year}</p>
            <p className="text-[var(--color-ink-soft)]">
              {current.grade} {current.volume} · 词条 {current.wordCount} 个 · 单元{' '}
              {current.unitCount} 个
            </p>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-[var(--color-ink-soft)]">
          该账号的教材已固定为这一册，以保住已有学习进度。
        </p>
      </section>
    )
  }

  return (
    <section className="card px-5 py-4">
      <h2 className="text-sm font-extrabold">选择教材</h2>
      <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
        按年级和册次找到孩子正在学的教材，选定后可从指定单元开始学习。
      </p>

      {/* 第一级：年级 */}
      <div className="mt-3">
        <p className="mb-1.5 text-xs font-bold text-[var(--color-ink-soft)]">年级</p>
        <div className="flex flex-wrap gap-2">
          {gradeList.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => pickGrade(item)}
              className={`h-9 rounded-full px-4 text-xs font-extrabold ${
                grade === item
                  ? 'bg-[var(--color-primary)] text-white'
                  : 'bg-white/80 text-[var(--color-ink-soft)]'
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      {/* 第二级：上下册 */}
      {grade && (
        <div className="mt-3">
          <p className="mb-1.5 text-xs font-bold text-[var(--color-ink-soft)]">册次</p>
          <div className="flex flex-wrap gap-2">
            {VOLUMES.map((item) => {
              const has = books.some((book) => book.grade === grade && book.volume === item)
              if (!has) return null
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => pickVolume(item)}
                  className={`h-9 rounded-full px-4 text-xs font-extrabold ${
                    volume === item
                      ? 'bg-[var(--color-primary)] text-white'
                      : 'bg-white/80 text-[var(--color-ink-soft)]'
                  }`}
                >
                  {item}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* 第三级：教材 */}
      {grade && volume && (
        <div className="mt-3">
          <p className="mb-1.5 text-xs font-bold text-[var(--color-ink-soft)]">
            教材（{candidates.length} 本）
          </p>
          <div className="max-h-64 space-y-1.5 overflow-y-auto">
            {candidates.map((book) => (
              <button
                key={book.id}
                type="button"
                onClick={() => pickBook(book)}
                className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left ${
                  selected?.id === book.id
                    ? 'bg-[#eef1ff] ring-2 ring-[var(--color-primary)]'
                    : 'bg-white/70'
                }`}
              >
                {book.cover ? (
                  <img
                    src={book.cover}
                    alt=""
                    className="h-12 w-9 shrink-0 rounded object-cover"
                    loading="lazy"
                  />
                ) : (
                  <span className="grid h-12 w-9 shrink-0 place-items-center rounded bg-white/60 text-[10px] text-[var(--color-ink-soft)]">
                    无图
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-extrabold">{book.version}</span>
                  <span className="block truncate text-[11px] text-[var(--color-ink-soft)]">
                    {book.publisher} · {book.wordCount} 词 · {book.unitCount} 单元
                  </span>
                </span>
              </button>
            ))}
            {candidates.length === 0 && (
              <p className="px-1 text-xs text-[var(--color-ink-soft)]">该年级册次暂无教材</p>
            )}
          </div>
        </div>
      )}

      {/* 选中教材：封面与编辑信息 */}
      {selected && (
        <div className="mt-4 rounded-2xl bg-white/70 p-3">
          <div className="flex gap-3">
            {selected.cover ? (
              <img
                src={selected.cover}
                alt={`${selected.version} 封面`}
                className="h-28 w-21 shrink-0 rounded-lg object-cover"
              />
            ) : (
              <span className="grid h-28 w-21 shrink-0 place-items-center rounded-lg bg-white/60 text-xs text-[var(--color-ink-soft)]">
                无封面
              </span>
            )}
            <div className="min-w-0 flex-1 text-xs">
              <p className="text-sm font-extrabold">{selected.version}</p>
              <p className="mt-1 text-[var(--color-ink-soft)]">出版社：{selected.publisher}</p>
              <p className="text-[var(--color-ink-soft)]">编辑主编：{selected.editor}</p>
              <p className="text-[var(--color-ink-soft)]">教材年度：{selected.year}</p>
              <p className="text-[var(--color-ink-soft)]">
                年级册次：{selected.grade} {selected.volume}
              </p>
              <p className="text-[var(--color-ink-soft)]">
                词条 {selected.wordCount} 个 · 单元 {selected.unitCount} 个
              </p>
            </div>
          </div>

          {/* 开始单元 */}
          <div className="mt-3">
            <p className="mb-1.5 text-xs font-bold text-[var(--color-ink-soft)]">
              开始单元（学习顺序从该单元开始，之后循环往后）
            </p>
            <div className="flex flex-wrap gap-1.5">
              {Array.from({ length: selected.unitCount }, (_, index) => index + 1).map((unit) => (
                <button
                  key={unit}
                  type="button"
                  onClick={() => setStartUnit(unit)}
                  className={`h-8 min-w-9 rounded-lg px-2 text-[11px] font-extrabold ${
                    startUnit === unit
                      ? 'bg-[var(--color-primary)] text-white'
                      : 'bg-white text-[var(--color-ink-soft)]'
                  }`}
                >
                  U{unit}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setConfirming(true)}
            disabled={busy}
            className="btn-primary mt-3 h-11 w-full text-sm"
          >
            {busy ? '正在切换…' : '确定使用这本教材'}
          </button>
        </div>
      )}

      {/* 确认弹窗 */}
      {confirming && selected && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/45 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 text-center shadow-xl">
            <div className="text-3xl">📘</div>
            <h3 className="mt-2 text-base font-extrabold">确认选择这本教材？</h3>
            <p className="mt-2 text-xs text-[var(--color-ink-soft)]">
              {selected.version}
              <br />
              {selected.publisher} · {selected.grade} {selected.volume}
              <br />
              从 Unit {startUnit} 开始学习
            </p>
            <p className="mt-2 rounded-lg bg-[#fff7e6] px-2 py-1.5 text-[11px] font-bold text-[#a4711b]">
              切换教材后，原教材的学习进度与错词本将不再适用于新教材。
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="btn-soft h-11 flex-1 text-xs"
              >
                再想想
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirming(false)
                  onConfirm(selected, startUnit)
                }}
                className="btn-primary h-11 flex-1 text-xs"
              >
                确认选择
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
