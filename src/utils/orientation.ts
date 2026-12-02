import { useSyncExternalStore } from 'react'

/**
 * 屏幕方向适配：
 * - auto：跟随设备旋转（matchMedia orientation），手机横过来自动切换横屏布局
 * - landscape / portrait：用户点按钮手动锁定，覆盖设备方向
 * - fake-landscape：伪横屏，整页旋转 90° 渲染。微信内置浏览器常常不跟随
 *   系统旋转，此时用伪横屏保证横屏布局可用。
 *
 * 偏好仅存本地 localStorage（独立 key），不进同步数据，避免多设备互相覆盖、
 * 也不会污染学习进度。
 */

export type OrientationMode = 'auto' | 'landscape' | 'portrait' | 'fake-landscape'
export type EffectiveOrientation = 'landscape' | 'portrait' | 'fake-landscape'

const STORAGE_KEY = 'word-adventure:orientation'

function readStoredMode(): OrientationMode {
  if (typeof window === 'undefined') return 'auto'
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw === 'landscape' || raw === 'portrait' || raw === 'fake-landscape') return raw
  } catch {
    // 隐私模式或存储不可用时回退 auto
  }
  return 'auto'
}

let mode: OrientationMode = typeof window === 'undefined' ? 'auto' : readStoredMode()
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
      if (next === 'auto') window.localStorage.removeItem(STORAGE_KEY)
      else window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // 存储失败不影响本次切换
    }
  }
  emit()
}

/** 按钮点击：auto → landscape → portrait → fake-landscape → auto 循环 */
export function cycleOrientationMode(): OrientationMode {
  const next: OrientationMode =
    mode === 'auto'
      ? 'landscape'
      : mode === 'landscape'
        ? 'portrait'
        : mode === 'portrait'
          ? 'fake-landscape'
          : 'auto'
  setOrientationMode(next)
  return next
}

function detectOrientation(): EffectiveOrientation {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'portrait'
  }
  return window.matchMedia('(orientation: landscape)').matches ? 'landscape' : 'portrait'
}

export function getEffectiveOrientation(): EffectiveOrientation {
  if (mode === 'auto') return detectOrientation()
  return mode
}

// 设备旋转时通知 auto 模式的订阅者重新渲染
if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mql = window.matchMedia('(orientation: landscape)')
  const onChange = (): void => {
    if (mode === 'auto') emit()
  }
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', onChange)
  } else if (typeof mql.addListener === 'function') {
    // Safari < 14 兼容
    mql.addListener(onChange)
  }
}

export function useEffectiveOrientation(): EffectiveOrientation {
  return useSyncExternalStore(
    subscribe,
    getEffectiveOrientation,
    getEffectiveOrientation,
  )
}

export function useOrientationMode(): OrientationMode {
  return useSyncExternalStore(subscribe, getOrientationMode, getOrientationMode)
}
