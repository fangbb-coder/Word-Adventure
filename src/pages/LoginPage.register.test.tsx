// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import LoginPage from './LoginPage'

vi.mock('../utils/orientation', () => ({
  useTextInputKeyboard: () => ({
    landscape: false,
    virtualKeyboard: false,
    systemKeyboard: false,
    setSystemKeyboard: vi.fn(),
  }),
}))

const { login, register } = vi.hoisted(() => ({
  login: vi.fn(),
  register: vi.fn(),
}))

vi.mock('../services/auth', () => ({ login, register }))

afterEach(() => {
  vi.clearAllMocks()
})

function renderLogin(onLoggedIn = vi.fn()) {
  render(<LoginPage offline={false} onLoggedIn={onLoggedIn} />)
  fireEvent.click(screen.getByRole('button', { name: '注册新账号' }))
  return onLoggedIn
}

function fill(username: string, password: string, confirmation = password) {
  fireEvent.change(screen.getByLabelText('用户名'), { target: { value: username } })
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: password } })
  fireEvent.change(screen.getByLabelText('确认密码'), { target: { value: confirmation } })
}

describe('登录页自助注册', () => {
  it('注册成功后将服务端规范用户名交给现有登录初始化流程', async () => {
    register.mockResolvedValue({ ok: true, user: { username: 'Child01', role: 'user' } })
    const onLoggedIn = renderLogin()
    fill('child01', 'abc123')
    fireEvent.click(screen.getByRole('button', { name: /^注册$/ }))

    await waitFor(() => expect(register).toHaveBeenCalledWith('child01', 'abc123'))
    expect(onLoggedIn).toHaveBeenCalledWith({ username: 'Child01', role: 'user' })
  })

  it('密码不符合 6 位字母数字组合时不发送请求', () => {
    renderLogin()
    fill('child02', 'abcdef')
    fireEvent.click(screen.getByRole('button', { name: /^注册$/ }))
    expect(screen.getByText('密码需为 6 位，且同时包含字母和数字')).toBeTruthy()
    expect(register).not.toHaveBeenCalled()
  })

  it('两次密码不一致时不发送请求', () => {
    renderLogin()
    fill('child03', 'abc123', 'abc124')
    fireEvent.click(screen.getByRole('button', { name: /^注册$/ }))
    expect(screen.getByText('两次输入的密码不一致')).toBeTruthy()
    expect(register).not.toHaveBeenCalled()
  })

  it('达到每日注册上限时显示安全策略提示', async () => {
    register.mockResolvedValue({ ok: false, reason: 'daily-limit' })
    renderLogin()
    fill('child04', 'abc123')
    fireEvent.click(screen.getByRole('button', { name: /^注册$/ }))
    expect(await screen.findByText('因安全策略限制，当前网络今天注册用户较多，请明天再试')).toBeTruthy()
  })
})
