import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { WordEntry } from '../types'
import { cycleOrientationMode, useEffectiveOrientation, useOrientationMode } from '../utils/orientation'

export function PageShell({ children, narrow = false }: { children: ReactNode; narrow?: boolean }) {
  return (
    <div
      className="page-shell min-h-screen w-full pb-16 pt-6"
      style={{
        paddingLeft: 'max(1rem, env(safe-area-inset-left))',
        paddingRight: 'max(1rem, env(safe-area-inset-right))',
      }}
    >
      <div
        className={`mx-auto w-full ${narrow ? 'max-w-xl' : 'max-w-md sm:max-w-2xl lg:max-w-4xl'}`}
      >
        {children}
      </div>
    </div>
  )
}

/** 横竖屏手动切换：竖屏 → 横屏 → 伪横屏（整页旋转）循环，无自动档 */
export function OrientationToggle() {
  const mode = useOrientationMode()
  const effective = useEffectiveOrientation()
  const isLandscape = effective === 'landscape' || effective === 'fake-landscape'
  const title =
    mode === 'portrait'
      ? '竖屏，点击切换横屏'
      : mode === 'landscape'
        ? '横屏，点击切回竖屏'
        : '横屏（整页旋转，微信可用），点击切回竖屏'
  return (
    <button
      type="button"
      onClick={cycleOrientationMode}
      aria-label="切换横竖屏布局"
      title={title}
      className="fixed bottom-4 right-4 z-50 grid h-10 w-10 place-items-center rounded-full border border-white/70 bg-white/85 text-base shadow-lg backdrop-blur transition active:scale-95"
    >
      <span
        aria-hidden="true"
        className="inline-block transition-transform duration-300"
        style={{ transform: isLandscape ? 'rotate(90deg)' : 'none' }}
      >
        📱
      </span>
      {mode !== 'portrait' && (
        <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-[var(--color-primary)] ring-2 ring-white" />
      )}
    </button>
  )
}

export function TopBar({ title, back = true }: { title: string; back?: boolean }) {
  const navigate = useNavigate()
  return (
    <div className="mb-4 flex items-center gap-3">
      {back && (
        <button
          type="button"
          aria-label="返回"
          onClick={() => navigate(-1)}
          className="btn-soft h-11 w-11 shrink-0 rounded-full text-xl"
        >
          ←
        </button>
      )}
      <h1 className="text-xl font-extrabold tracking-wide">{title}</h1>
    </div>
  )
}

export function ProgressBar({ percent, tone = 'primary' }: { percent: number; tone?: 'primary' | 'mint' | 'sun' }) {
  const colors: Record<string, string> = {
    primary: 'bg-[var(--color-primary)]',
    mint: 'bg-[var(--color-mint)]',
    sun: 'bg-[var(--color-sun)]',
  }
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/70">
      <div
        className={`h-full rounded-full transition-[width] duration-300 ${colors[tone]}`}
        style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
      />
    </div>
  )
}

export function StarRow({ stars, size = 'text-lg' }: { stars: number; size?: string }) {
  return (
    <span className={`${size} tracking-tight`} aria-label={`${stars} 星`}>
      {[1, 2, 3].map((index) => (
        <span key={index} className={index <= stars ? '' : 'opacity-25'}>
          ⭐
        </span>
      ))}
    </span>
  )
}

/** 有 AI 插画时显示图片，缺失或加载失败回退 emoji */
export function WordArt({
  word,
  className = 'h-24 w-24',
  emojiClass = 'text-6xl',
}: {
  word: Pick<WordEntry, 'image' | 'emoji' | 'word'>
  className?: string
  emojiClass?: string
}) {
  // 记录「加载失败的那个地址」而不是布尔值：同一实例换到下一个词时，
  // 只要图片地址变了就重新尝试，不会被上一个词的失败状态污染。
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  if (word.image && failedSrc !== word.image) {
    return (
      <img
        src={word.image}
        alt={word.word}
        loading="lazy"
        onError={() => setFailedSrc(word.image as string)}
        className={`${className} object-contain`}
      />
    )
  }
  if (word.emoji) {
    return (
      <span className={emojiClass} aria-hidden="true">
        {word.emoji}
      </span>
    )
  }
  // 既无插画也无 emoji：退回首字母色块，至少有个视觉锚点
  const initial = word.word.trim().charAt(0).toUpperCase() || '?'
  return (
    <span
      aria-hidden="true"
      className={`${className} grid place-items-center rounded-2xl bg-[#eef1ff] text-3xl font-extrabold text-[var(--color-primary-deep)]`}
    >
      {initial}
    </span>
  )
}

export function EntryButton({
  to,
  icon,
  label,
  hint,
}: {
  to: string
  icon: ReactNode
  label: string
  hint?: string
}) {
  return (
    <Link
      to={to}
      className="card flex flex-col items-center gap-1 px-3 py-4 text-center transition hover:-translate-y-0.5"
    >
      <span className="text-2xl" aria-hidden="true">
        {icon}
      </span>
      <span className="text-sm font-bold">{label}</span>
      {hint && <span className="text-[11px] text-[var(--color-ink-soft)]">{hint}</span>}
    </Link>
  )
}

export function EmptyState({ icon, title, hint }: { icon: string; title: string; hint?: string }) {
  return (
    <div className="card flex flex-col items-center gap-2 px-6 py-10 text-center">
      <span className="text-4xl" aria-hidden="true">
        {icon}
      </span>
      <p className="font-bold">{title}</p>
      {hint && <p className="text-sm text-[var(--color-ink-soft)]">{hint}</p>}
    </div>
  )
}
