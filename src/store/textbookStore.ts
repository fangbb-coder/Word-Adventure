import { create } from 'zustand'
import { DEFAULT_TEXTBOOK_ID } from '../data/textbooks'
import { defaultTextbook, loadTextbook, type Textbook } from '../services/textbook'

export type TextbookSelectionResult = 'selected' | 'same' | 'error' | 'stale'

/** 只允许最后一次教材选择落地；同一目标的并发调用共享同一个请求 */
let textbookRequestSeq = 0
let inFlightTarget = ''
let inFlightPromise: Promise<TextbookSelectionResult> | null = null

interface TextbookState {
  /** 当前加载的教材 */
  textbook: Textbook
  /** 是否正在切换教材 */
  loading: boolean
  /** 切换失败时的错误信息 */
  error: string
  /**
   * 切换到指定教材。
   * 教材 id 缺省（或等于默认教材）时直接用内置词库，不产生网络请求。
   */
  selectTextbook: (id: string) => Promise<TextbookSelectionResult>
}

export const useTextbook = create<TextbookState>()((set, get) => ({
  textbook: defaultTextbook(),
  loading: false,
  error: '',
  selectTextbook: async (id: string) => {
    const target = id || DEFAULT_TEXTBOOK_ID
    if (target === get().textbook.id && !inFlightPromise) return 'same'
    if (inFlightPromise && inFlightTarget === target) return inFlightPromise

    const request = ++textbookRequestSeq
    set({ loading: true, error: '' })
    const operation = (async (): Promise<TextbookSelectionResult> => {
      try {
        const textbook = await loadTextbook(target)
        if (request !== textbookRequestSeq) return 'stale'
        set({ textbook, loading: false, error: '' })
        return 'selected'
      } catch (error) {
        if (request !== textbookRequestSeq) return 'stale'
        set({
          loading: false,
          error: error instanceof Error ? error.message : '教材加载失败',
        })
        return 'error'
      }
    })()
    inFlightTarget = target
    inFlightPromise = operation
    const result = await operation
    if (request === textbookRequestSeq) {
      inFlightPromise = null
      inFlightTarget = ''
    }
    return result
  },
}))
