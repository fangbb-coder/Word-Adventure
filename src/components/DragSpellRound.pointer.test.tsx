// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render } from '@testing-library/react'

vi.mock('../store/gameStore', () => ({
  useGame: () => ({ settings: { sound: false } }),
}))

vi.mock('../services/audio', () => ({
  sfx: { correct: vi.fn(), wrong: vi.fn() },
}))

import DragSpellRound from './DragSpellRound'
import { WORDS } from '../data/words'

const word = WORDS.find((item) => item.id === 'doctor')!

function dispatchPointer(type: string, pointerId: number) {
  act(() => {
    window.dispatchEvent(new PointerEvent(type, { pointerId, clientX: 0, clientY: 0 }))
  })
}

function firstTile(container: HTMLElement): HTMLElement {
  return container.querySelector('[aria-label^="字母"]') as HTMLElement
}

function slotsFilled(container: HTMLElement): number {
  return Array.from(container.querySelectorAll('[data-slot-index]')).filter(
    (element) => Boolean((element as HTMLElement).textContent),
  ).length
}

describe('DragSpellRound 指针事件隔离', () => {
  it('pointercancel 不会把字母误放进槽位', () => {
    const { container } = render(<DragSpellRound words={[word]} title="测试" onDone={() => {}} onExit={() => {}} />)
    const tile = firstTile(container)
    fireEvent.pointerDown(tile, { pointerId: 1, clientX: 0, clientY: 0 })

    dispatchPointer('pointercancel', 1)

    expect(slotsFilled(container)).toBe(0)
  })

  it('另一只手指的 pointerup 不会结束当前拖拽', () => {
    const { container } = render(<DragSpellRound words={[word]} title="测试" onDone={() => {}} onExit={() => {}} />)
    const tile = firstTile(container)
    fireEvent.pointerDown(tile, { pointerId: 1, clientX: 0, clientY: 0 })

    dispatchPointer('pointerup', 2)

    expect(slotsFilled(container)).toBe(0)
  })
})
