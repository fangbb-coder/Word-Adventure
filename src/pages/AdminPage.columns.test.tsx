// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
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
    users: [
      {
        id: 'u1',
        username: 'alice',
        role: 'user',
        createdAt: '2026-12-01T00:00:00.000Z',
        lastLoginAt: '2026-12-10T08:30:00.000Z',
        clearedLevels: 3,
      },
      {
        id: 'u2',
        username: 'bob',
        role: 'user',
        createdAt: '2026-12-02T00:00:00.000Z',
        lastLoginAt: '',
        clearedLevels: 0,
      },
    ],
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

describe('管理员用户列表展示列', () => {
  it('展示每个用户的上次登录时间与通关数，未登录时显示从未登录', async () => {
    renderAdmin()

    expect(await screen.findByText(/闯关：3 关/)).toBeTruthy()
    expect(screen.getByText(/闯关：0 关/)).toBeTruthy()
    expect(screen.getAllByText(/上次登录：/).length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText(/从未登录/)).toBeTruthy()
  })
})
