import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'

// 语音与音效在测试里不需要真的播放
vi.mock('../services/speech', () => ({
  speakWord: vi.fn(async () => true),
  stopSpeaking: vi.fn(),
  preloadWords: vi.fn(),
  playPetAudio: vi.fn(async () => true),
  preloadPetAudio: vi.fn(),
  speakChinese: vi.fn(async () => true),
  speakEnglish: vi.fn(async () => true),
  isSpeechSupported: vi.fn(() => true),
  unlockAudio: vi.fn(),
}))

vi.mock('../services/audio', () => ({
  sfx: {
    tap: vi.fn(),
    correct: vi.fn(),
    wrong: vi.fn(),
    complete: vi.fn(),
    feed: vi.fn(),
  },
}))

vi.mock('../services/sync', () => ({
  fetchRemote: vi.fn(async () => ({ status: 'empty' as const })),
  pushRemote: vi.fn(async () => 'ok'),
  schedulePush: vi.fn(),
  cancelPush: vi.fn(),
  syncStatusFromPush: vi.fn(() => 'synced'),
}))

import SpellRound from './SpellRound'
import { WORDS } from '../data/words'

const words = ['doctor', 'farmer', 'nurse'].map(
  (id) => WORDS.find((word) => word.id === id)!,
)

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function answerWith(text: string): Promise<void> {
  const input = screen.getByLabelText('输入英文单词，输入完整后自动判定')
  await act(async () => {
    fireEvent.change(input, { target: { value: text } })
  })
  // 320ms 后自动判定
  await advance(400)
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('SpellRound 三种题型', () => {
  it('看图拼写给图片、不给中文意思', () => {
    render(<SpellRound words={words} title="测试" onFinish={() => {}} onExit={() => {}} />)
    expect(screen.getByAltText('doctor')).toBeTruthy()
    expect(screen.queryByText('医生')).toBeNull()
  })

  it('听音拼写也给图片帮助回忆，但不给中文意思', async () => {
    render(<SpellRound words={words} title="测试" onFinish={() => {}} onExit={() => {}} />)
    await answerWith('doctor')
    await advance(1600)

    expect(screen.getByText('听音拼单词')).toBeTruthy()
    expect(screen.getByAltText('farmer')).toBeTruthy()
    expect(screen.queryByText('农场主；农民')).toBeNull()
  })

  it('快速拼写给中文意思，也给图片', async () => {
    render(<SpellRound words={words} title="测试" onFinish={() => {}} onExit={() => {}} />)
    await answerWith('doctor')
    await advance(1600)
    await answerWith('farmer')
    await advance(1600)

    expect(screen.getByText('快速拼写')).toBeTruthy()
    expect(screen.getByAltText('nurse')).toBeTruthy()
    expect(screen.getByText('护士')).toBeTruthy()
  })
})
