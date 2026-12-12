// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import LoginPage from './LoginPage'

vi.mock('../utils/orientation', () => ({
  useTextInputKeyboard: () => ({
    landscape: true,
    virtualKeyboard: true,
    systemKeyboard: false,
    setSystemKeyboard: vi.fn(),
  }),
}))

vi.mock('../services/auth', () => ({
  login: vi.fn(async () => ({ ok: false, reason: 'offline' as const })),
  register: vi.fn(async () => ({ ok: false, reason: 'offline' as const })),
}))

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('登录页内置键盘长按删除', () => {
  it('长按删除键会连续删除多个字符', async () => {
    render(<LoginPage offline={false} onLoggedIn={() => {}} />)

    await act(async () => {
      fireEvent.focus(screen.getByLabelText('密码'))
    })
    for (const key of ['a', 'b', 'c']) {
      await act(async () => {
        fireEvent.click(screen.getByText(key))
      })
    }
    expect((screen.getByLabelText('密码') as HTMLInputElement).value).toBe('abc')

    fireEvent.pointerDown(screen.getByRole('button', { name: /删除/ }), { pointerId: 1, clientX: 0, clientY: 0 })
    await advance(450 + 80 * 4)

    expect((screen.getByLabelText('密码') as HTMLInputElement).value).toBe('')
  })
})
