import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

// 回炉阶段是否继续失败（两种场景分别验证「答对」与「没答对」）
const restudy = vi.hoisted(() => ({ meaningFails: false, spellFails: false }))

// 同步服务在测试里不真的发请求
vi.mock('../services/sync', () => ({
  fetchRemote: vi.fn(async () => ({ status: 'empty' as const })),
  pushRemote: vi.fn(async () => 'ok'),
  schedulePush: vi.fn(),
  cancelPush: vi.fn(),
  resetSyncRevision: vi.fn(),
  syncStatusFromPush: vi.fn(() => 'synced'),
}))

vi.mock('../services/speech', () => ({
  speakWord: vi.fn(async () => true),
  stopSpeaking: vi.fn(),
  preloadWords: vi.fn(),
  speakChinese: vi.fn(async () => true),
  speakEnglish: vi.fn(async () => true),
  isSpeechSupported: vi.fn(() => true),
  unlockAudio: vi.fn(),
}))

// 三个题目组件换成「一键交出本轮结果」的假组件
vi.mock('../components/StudyRound', () => ({
  default: ({ onDone }: { onDone: () => void }) => (
    <button type="button" onClick={() => onDone()}>
      认读完成
    </button>
  ),
}))

// 学习后新增的拖拽拼写环节同样一键通过
vi.mock('../components/DragSpellRound', () => ({
  default: ({ onDone }: { onDone: () => void }) => (
    <button type="button" onClick={() => onDone()}>
      拼一拼完成
    </button>
  ),
}))

vi.mock('../components/MeaningRound', () => ({
  default: ({
    words,
    onFinish,
    recordProgress,
  }: {
    words: { id: string }[]
    onFinish: (result: { correct: number; total: number; wrongIds: string[] }) => void
    recordProgress?: boolean
  }) => {
    // 首轮故意错第一个词；回炉轮（只有一个词）按 restudy.meaningFails 决定
    const isRestudy = words.length === 1
    const wrongIds = isRestudy
      ? restudy.meaningFails
        ? [words[0].id]
        : []
      : [words[0].id]
    return (
      <div>
        <span data-testid="meaning-record">{String(recordProgress)}</span>
        <button
          type="button"
          onClick={() =>
            onFinish({
              correct: words.length - wrongIds.length,
              total: words.length,
              wrongIds,
            })
          }
        >
          意思完成
        </button>
      </div>
    )
  },
}))

vi.mock('../components/SpellRound', () => ({
  default: ({
    words,
    onFinish,
    recordProgress,
  }: {
    words: { id: string }[]
    onFinish: (result: {
      correct: number
      total: number
      wrongIds: string[]
      failedIds: string[]
    }) => void
    recordProgress?: boolean
  }) => {
    const isRestudy = words.length === 1
    const failedIds = isRestudy
      ? restudy.spellFails
        ? [words[0].id]
        : []
      : [words[0].id]
    return (
      <div>
        <span data-testid="spell-record">{String(recordProgress)}</span>
        <button
          type="button"
          onClick={() =>
            onFinish({
              correct: words.length - failedIds.length,
              total: words.length,
              wrongIds: failedIds,
              failedIds,
            })
          }
        >
          拼写完成
        </button>
      </div>
    )
  },
}))

import SpellingPage from './SpellingPage'
import { createDefaultData } from '../services/storage'
import { useGame } from '../store/gameStore'

/** 走完一整场练习：认读 → 拖拽拼写 → 选意思 → 拼写 →（错词回炉）→ 选意思 → 重拼 */
async function playSession(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByText('认读完成'))
  })
  // 首轮学习后进入拖拽拼写；错词回炉没有这个环节
  if (screen.queryByText('拼一拼完成')) {
    await act(async () => {
      fireEvent.click(screen.getByText('拼一拼完成'))
    })
  }
  await act(async () => {
    fireEvent.click(screen.getByText('意思完成'))
  })
  await act(async () => {
    fireEvent.click(screen.getByText('拼写完成'))
  })
  // 有错词 → 进入回炉：认读 → 选意思 → 重拼
  if (screen.queryByText('认读完成')) {
    await act(async () => {
      fireEvent.click(screen.getByText('认读完成'))
    })
    await act(async () => {
      fireEvent.click(screen.getByText('意思完成'))
    })
    await act(async () => {
      fireEvent.click(screen.getByText('拼写完成'))
    })
  }
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/play/1']}>
      <Routes>
        <Route path="/play/:levelId" element={<SpellingPage />} />
        <Route path="/result" element={<div>结算页</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  localStorage.clear()
  restudy.meaningFails = false
  restudy.spellFails = false
  useGame.setState({ ...createDefaultData(), syncStatus: 'idle', hydrated: true })
})

describe('闯关结算口径', () => {
  it('意思题与拼写题都答对的词，进度只记一次（不是两次）', async () => {
    renderPage()
    await playSession()

    const state = useGame.getState()
    const result = state.lastResult
    expect(result).toBeTruthy()
    // 8 个词全部答对：星级按 8/8 算
    expect(result?.correct).toBe(8)
    expect(result?.total).toBe(8)
    expect(result?.stars).toBe(3)
    // 每个词只记一次进度：correctCount 是 1，不是 2
    expect(state.wordProgress['pe'].correctCount).toBe(1)
    expect(state.wordProgress['job'].correctCount).toBe(1)
    expect(state.wordProgress['doctor'].correctCount).toBe(1)
  })

  it('错词回炉答对：只把这个词改成对，不额外加分', async () => {
    renderPage()
    await playSession()

    const state = useGame.getState()
    // 回炉把唯一错的那个词救回来了 → 8/8
    expect(state.lastResult?.correct).toBe(8)
    expect(state.wordProgress['pe'].incorrectCount).toBe(0)
    expect(state.wordProgress['pe'].correctCount).toBe(1)
    expect(state.wrongBook).not.toContain('pe')
  })

  it('错词回炉仍然答错：这个词只记一次失败', async () => {
    restudy.meaningFails = true
    restudy.spellFails = true
    renderPage()
    await playSession()

    const state = useGame.getState()
    // 7 个词对、1 个词错
    expect(state.lastResult?.correct).toBe(7)
    expect(state.lastResult?.total).toBe(8)
    expect(state.lastResult?.stars).toBe(2)
    // 错的那个词只记一次错误（不是意思题一次 + 拼写题一次）
    expect(state.wordProgress['pe'].incorrectCount).toBe(1)
    expect(state.wordProgress['pe'].correctCount).toBe(0)
    expect(state.wrongBook).toContain('pe')
  })

  it('题目组件不再自己写进度，由页面统一记录', async () => {
    renderPage()
    await act(async () => {
      fireEvent.click(screen.getByText('认读完成'))
    })
    await act(async () => {
      fireEvent.click(screen.getByText('拼一拼完成'))
    })
    expect(screen.getByTestId('meaning-record').textContent).toBe('false')
    await act(async () => {
      fireEvent.click(screen.getByText('意思完成'))
    })
    expect(screen.getByTestId('spell-record').textContent).toBe('false')
  })
})
