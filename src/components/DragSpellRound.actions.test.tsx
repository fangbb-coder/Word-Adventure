// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'

const { recordAnswer, speakWord } = vi.hoisted(() => ({
  recordAnswer: vi.fn(),
  speakWord: vi.fn(async () => true),
}))

vi.mock('../store/gameStore', () => ({
  useGame: () => ({ settings: { sound: false }, recordAnswer }),
}))

vi.mock('../services/audio', () => ({
  sfx: { correct: vi.fn(), wrong: vi.fn() },
}))

vi.mock('../services/speech', () => ({
  speakWord,
  stopSpeaking: vi.fn(),
}))

import DragSpellRound from './DragSpellRound'
import { WORDS } from '../data/words'

const word = WORDS.find((item) => item.id === 'doctor')!
const nextWord = WORDS.find((item) => item.id !== word.id)!

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function tileButtons(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll('[aria-label^="字母"]'))
}

/** 按给定字母序列依次点击字母块，模拟一次完整拼写 */
async function tapSequence(container: HTMLElement, sequence: string) {
  const used = new Set<HTMLElement>()
  for (const char of sequence) {
    const tile = tileButtons(container).find(
      (node) => !used.has(node) && node.textContent === char,
    )
    if (!tile) throw new Error(`字母池缺少 ${char}`)
    used.add(tile)
    await act(async () => {
      fireEvent.click(tile)
    })
  }
}

/** 故意拼错：把正确字母顺序反转后填入 */
async function tapWrong(container: HTMLElement) {
  const answer = word.word.split('').reverse().join('')
  await tapSequence(container, answer)
}

beforeEach(() => {
  vi.useFakeTimers()
  recordAnswer.mockClear()
  speakWord.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('DragSpellRound 发音与不会按钮', () => {
  it('点击听发音会用当前单词调用发音服务', async () => {
    render(<DragSpellRound words={[word]} title="测试" onDone={() => {}} onExit={() => {}} />)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /听发音/ }))
    })

    expect(speakWord).toHaveBeenCalledWith(word.word, word.id, 0.85, word.audio)
  })

  it('点击不会会记一次错题并展示正确拼写', async () => {
    const { container } = render(
      <DragSpellRound words={[word]} title="测试" onDone={() => {}} onExit={() => {}} />,
    )

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /不会/ }))
    })

    expect(recordAnswer).toHaveBeenCalledTimes(1)
    expect(recordAnswer).toHaveBeenCalledWith(word.id, false)
    expect(screen.getByText(/正确拼写/)).toBeTruthy()
    expect(tileButtons(container).length).toBeGreaterThan(0)
  })
})

describe('DragSpellRound 连续失败处理', () => {
  it('失败达到三次时只记一次错题并自动进入下一个单词', async () => {
    const { container } = render(
      <DragSpellRound
        words={[word, nextWord]}
        title="测试"
        onDone={() => {}}
        onExit={() => {}}
      />,
    )

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await tapWrong(container)
      await advance(800)
    }

    expect(recordAnswer).toHaveBeenCalledTimes(1)
    expect(recordAnswer).toHaveBeenCalledWith(word.id, false)
    expect(screen.getAllByText(/正确拼写/).length).toBeGreaterThan(0)

    await advance(3000)
    expect(screen.getAllByText('2 / 2').length).toBeGreaterThan(0)
  })
})
