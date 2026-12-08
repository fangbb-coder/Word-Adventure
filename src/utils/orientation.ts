import { useSyncExternalStore, useState } from 'react'

/**
 * 屏幕方向适配（纯手动，不再自动跟随设备旋转）：
 * - portrait：竖屏布局（默认）
 * - landscape：横屏布局，内容铺满全宽
 * - fake-landscape：伪横屏，整页旋转 90° 渲染。微信内置浏览器不跟随系统旋转，
 *   用伪横屏保证横屏布局可用。
 *
 * 用户点右下角按钮手动切换；偏好仅存本地 localStorage（独立 key），
 * 不进同步数据，避免多设备互相覆盖、也不污染学习进度。
 */

export type OrientationMode = 'landscape' | 'portrait' | 'fake-landscape'
export type EffectiveOrientation = OrientationMode

const STORAGE_KEY = 'word-adventure:orientation'
const DEFAULT_MODE: OrientationMode = 'portrait'

function readStoredMode(): OrientationMode {
  if (typeof window === 'undefined') return DEFAULT_MODE
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw === 'landscape' || raw === 'portrait' || raw === 'fake-landscape') return raw
  } catch {
    // 隐私模式或存储不可用时回退默认竖屏
  }
  // 历史 auto 值或其它异常值统一归为竖屏：方向只由用户手动决定
  return DEFAULT_MODE
}

let mode: OrientationMode = readStoredMode()
const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getOrientationMode(): OrientationMode {
  return mode
}

export function setOrientationMode(next: OrientationMode): void {
  if (next === mode) return
  mode = next
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // 存储失败不影响本次切换
    }
  }
  emit()
}

/** 设备当前是否物理横屏（系统已横过来） */
function isPhysicalLandscape(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(orientation: landscape)').matches
  )
}

/**
 * 按钮点击：竖屏 ⇄ 横屏 两态切换，一次到位。
 * 从竖屏切横屏时：设备已物理横屏 → 用横屏布局（不旋转）；
 * 设备仍竖屏（如微信里手机竖握）→ 直接伪横屏整页旋转 90°，
 * 不再经过「横屏排版但不旋转」的中间态。
 */
export function cycleOrientationMode(): OrientationMode {
  const next: OrientationMode =
    mode === 'portrait' ? (isPhysicalLandscape() ? 'landscape' : 'fake-landscape') : 'portrait'
  setOrientationMode(next)
  return next
}

export function getEffectiveOrientation(): EffectiveOrientation {
  return mode
}

export function useEffectiveOrientation(): EffectiveOrientation {
  return useSyncExternalStore(subscribe, getEffectiveOrientation, getEffectiveOrientation)
}

export function useOrientationMode(): OrientationMode {
  return useSyncExternalStore(subscribe, getOrientationMode, getOrientationMode)
}

/** 账号、搜索等自由文本输入：默认应用键盘，也允许切换到系统键盘输入中文和符号 */
export function useTextInputKeyboard() {
  const landscape = useEffectiveOrientation() !== 'portrait'
  const [systemKeyboard, setSystemKeyboard] = useState(false)
  return {
    landscape,
    systemKeyboard,
    virtualKeyboard: landscape && !systemKeyboard,
    setSystemKeyboard,
  }
}
