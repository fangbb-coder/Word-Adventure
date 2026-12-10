// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import AdminPage from './AdminPage'

vi.mock('../utils/orientation', () => ({
  useTextInputKeyboard: () => ({
    landscape: true,
    virtualKeyboard: true,
    systemKeyboard: false,
    setSystemKeyboard: vi.fn(),
  }),
}))

const { fetchUsers } = vi.hoisted(() => ({
  fetchUsers: vi.fn(async () => ({
    ok: true,
    users: [{ id: 'u1', username: 'student', role: 'child' }],
  })),
}))

vi.mock('../services/auth', () => ({
  fetchUsers,
  createUser: vi.fn(),
  deleteUser: vi.fn(),
  resetUserPassword: vi.fn(),
}))

beforeEach(() => {
  fetchUsers.mockClear()
})

afterEach(() => {
  vi.clearAllMocks()
})

function renderAdmin() {
  return render(
    <MemoryRouter>
      <AdminPage user={{ username: 'admin', role: 'admin' }} />
    </MemoryRouter>,
  )
}

describe('后台重置密码弹窗状态', () => {
  it('关闭重置行后，键盘输入应回到新建账号用户名字段', async () => {
    renderAdmin()
    const resetButton = await screen.findByRole('button', { name: '重置密码' })

    await act(async () => {
      fireEvent.click(resetButton)
    })
    await act(async () => {
      fireEvent.click(resetButton)
    })
    await act(async () => {
      fireEvent.click(screen.getByText('a'))
    })

    expect((screen.getByLabelText('用户名') as HTMLInputElement).value).toBe('a')
  })
})
