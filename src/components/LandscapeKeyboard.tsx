/**
 * 横屏内置键盘。
 *
 * 系统输入法由操作系统控制，伪横屏（整页旋转 90°）时不会跟着旋转，
 * 会出现在屏幕侧面且保持竖屏方向。因此横屏时输入框一律设为只读，
 * 改用这个页面内绘制的键盘，方向与布局完全可控。
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

/** 在应用内键盘与系统输入法之间切换；系统模式可输入中文、下划线和任意密码符号 */
export function SystemKeyboardSwitch({
  enabled,
  onChange,
}: {
  enabled: boolean
  onChange: (enabled: boolean) => void
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!enabled)}
      className="mb-2 h-8 rounded-xl bg-white/80 px-3 text-xs font-bold text-[var(--color-primary-deep)]"
    >
      {enabled ? '切换回应用键盘' : '使用系统键盘（中文 / 符号）'}
    </button>
  )
}

const LETTER_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].map((row) => row.split(''))
const DIGIT_ROW = '1234567890'.split('')
const NUMERIC_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['0'],
]

interface LandscapeKeyboardProps {
  /** letters：字母 + 数字行；numeric：纯数字（密码等） */
  layout?: 'letters' | 'numeric'
  /** 字母布局下是否显示数字行；拼写只需字母时可关掉，节省高度 */
  digits?: boolean
  /** 是否提供大小写切换键（登录、创建账号需要输入大写字母时开启） */
  allowCase?: boolean
  onKey: (key: string) => void
  onDelete: () => void
  disabled?: boolean
}

export default function LandscapeKeyboard({
  layout = 'letters',
  digits = true,
  allowCase = false,
  onKey,
  onDelete,
  disabled = false,
}: LandscapeKeyboardProps) {
  const numeric = layout === 'numeric'
  const showDigits = !numeric && digits
  const [uppercase, setUppercase] = useState(false)
  const output = (key: string) => (uppercase ? key.toUpperCase() : key)

  // 删除键长按连续删除：按下先删一个，停住约 450ms 后每 80ms 删一个
  const holdTimer = useRef<number | null>(null)
  const repeatTimer = useRef<number | null>(null)

  const stopRepeat = useCallback(() => {
    if (holdTimer.current !== null) {
      window.clearTimeout(holdTimer.current)
      holdTimer.current = null
    }
    if (repeatTimer.current !== null) {
      window.clearInterval(repeatTimer.current)
      repeatTimer.current = null
    }
  }, [])

  useEffect(() => stopRepeat, [stopRepeat])

  function startDeleteHold(event: ReactPointerEvent<HTMLButtonElement>) {
    if (disabled) return
    // 阻止长按触发系统菜单 / 选中 / 二次聚焦
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    stopRepeat()
    onDelete()
    holdTimer.current = window.setTimeout(() => {
      repeatTimer.current = window.setInterval(() => onDelete(), 80)
    }, 450)
  }
  return (
    <div className="spell-keyboard mt-2 select-none">
      {(numeric ? NUMERIC_ROWS : LETTER_ROWS).map((row) => (
        <div key={row.join('')} className="mb-1 flex justify-center gap-1">
          {row.map((key) => (
            <button
              key={key}
              type="button"
              disabled={disabled}
              onClick={() => onKey(output(key))}
              className="spell-key"
            >
              {output(key)}
            </button>
          ))}
        </div>
      ))}
      {showDigits && (
        <div className="mb-1 flex justify-center gap-1">
          {DIGIT_ROW.map((key) => (
            <button
              key={key}
              type="button"
              disabled={disabled}
              onClick={() => onKey(key)}
              className="spell-key"
            >
              {key}
            </button>
          ))}
        </div>
      )}
      <div className="mt-1 flex justify-center gap-1">
        {allowCase && !numeric && (
          <button
            type="button"
            disabled={disabled}
            aria-pressed={uppercase}
            onClick={() => setUppercase((value) => !value)}
            className={`spell-key ${uppercase ? 'bg-[var(--color-primary)] text-white' : ''}`}
          >
            ⇧ 大写
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onPointerDown={startDeleteHold}
          onPointerUp={stopRepeat}
          onPointerCancel={stopRepeat}
          onPointerLeave={stopRepeat}
          onContextMenu={(event) => event.preventDefault()}
          onClick={(event) => {
            // 键盘（Tab + 回车）触发时没有 pointer 事件，补一次删除
            if (event.detail === 0) onDelete()
          }}
          className="spell-key spell-key-wide"
        >
          ⌫ 删除
        </button>
      </div>
    </div>
  )
}
