import { create } from 'zustand'
import { DEFAULT_TEXTBOOK_ID } from '../data/textbooks'
import { defaultTextbook, loadTextbook, type Textbook } from '../services/textbook'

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
  selectTextbook: (id: string) => Promise<void>
}

export const useTextbook = create<TextbookState>()((set, get) => ({
  textbook: defaultTextbook(),
  loading: false,
  error: '',
  selectTextbook: async (id: string) => {
    const target = id || DEFAULT_TEXTBOOK_ID
    if (target === get().textbook.id) return
    set({ loading: true, error: '' })
    try {
      const textbook = await loadTextbook(target)
      set({ textbook, loading: false, error: '' })
    } catch (error) {
      set({
        loading: false,
        error: error instanceof Error ? error.message : '教材加载失败',
      })
    }
  },
}))
