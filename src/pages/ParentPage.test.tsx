import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

// 同步与语音在测试里不需要真的请求/播放
vi.mock('../services/sync', () => ({
  fetchRemote: vi.fn(async () => null),
  pushRemote: vi.fn(async () => 'ok'),
  schedulePush: vi.fn(),
  cancelPush: vi.fn(),
  resetSyncRevision: vi.fn(),
  syncStatusFromPush: vi.fn(() => 'synced'),
  importRemote: vi.fn(async () => 'ok'),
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

// 教材索引在测试里用空表，避免真的发请求
vi.mock('../services/textbook', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/textbook')>()
  return { ...actual, loadTextbookIndex: vi.fn(async () => []) }
})

import ParentPage from './ParentPage'
import { createDefaultData } from '../services/storage'
import { useGame } from '../store/gameStore'

const user = { username: 'kid', role: 'user' as const }

/** 摆好账号状态：密码、是否已完成首次同步 */
function setupStore(pin: string, hydrated = true): void {
  const base = createDefaultData()
  useGame.setState({
    ...base,
    settings: { ...base.settings, pin },
    syncStatus: 'idle',
    hydrated,
  })
}

async function renderParent() {
  const result = render(
    <MemoryRouter>
      <ParentPage user={user} />
    </MemoryRouter>,
  )
  // 教材索引是异步加载的，等它落地再断言，避免 act 警告
  await act(async () => {
    await Promise.resolve()
  })
  return result
}

/** 点击后把组件挂载触发的异步加载一起跑完，避免 act 警告 */
async function click(element: HTMLElement) {
  await act(async () => {
    fireEvent.click(element)
  })
}

beforeEach(() => {
  localStorage.clear()
})

describe('家长中心密码门', () => {
  it('没设过密码时提示设置，并挡住宿材选择', async () => {
    setupStore('1234')
    await renderParent()
    expect(screen.getByText('请设置家长中心密码')).toBeTruthy()
    expect(screen.getByPlaceholderText('请输入4个数字')).toBeTruthy()
    expect(screen.getByRole('button', { name: '设置密码并进入家长中心' })).toBeTruthy()
    // 教材选择必须等密码通过之后才能操作
    expect(screen.queryByText('选择教材')).toBeNull()
    expect(screen.queryByText('学习概况')).toBeNull()
  })

  it('输入 4 位数字密码后设置成功并进入家长中心', async () => {
    setupStore('1234')
    await renderParent()
    fireEvent.change(screen.getByPlaceholderText('请输入4个数字'), { target: { value: '2345' } })
    await click(screen.getByRole('button', { name: '设置密码并进入家长中心' }))
    expect(screen.getByText('学习概况')).toBeTruthy()
    expect(screen.getByText('选择教材')).toBeTruthy()
    expect(useGame.getState().settings.pin).toBe('2345')
  })

  it('不足 4 位给出提示且不进入家长中心', async () => {
    setupStore('1234')
    await renderParent()
    fireEvent.change(screen.getByPlaceholderText('请输入4个数字'), { target: { value: '23' } })
    await click(screen.getByRole('button', { name: '设置密码并进入家长中心' }))
    expect(screen.getByText('请输入4个数字')).toBeTruthy()
    expect(screen.queryByText('学习概况')).toBeNull()
    expect(useGame.getState().settings.pin).toBe('1234')
  })

  it('已设过密码时改为输入密码，不再出现设置入口', async () => {
    setupStore('2345')
    await renderParent()
    expect(screen.getByText('请输入家长密码')).toBeTruthy()
    expect(screen.queryByText('请设置家长中心密码')).toBeNull()
    expect(screen.getByRole('button', { name: '进入家长中心' })).toBeTruthy()
    expect(screen.queryByText('选择教材')).toBeNull()
  })

  it('密码错误时提示重试且不进入家长中心', async () => {
    setupStore('2345')
    await renderParent()
    fireEvent.change(screen.getByPlaceholderText('····'), { target: { value: '1111' } })
    await click(screen.getByRole('button', { name: '进入家长中心' }))
    expect(screen.getByText('密码不正确，请重试')).toBeTruthy()
    expect(screen.queryByText('学习概况')).toBeNull()
  })

  it('密码正确才进入家长中心并解锁教材选择', async () => {
    setupStore('2345')
    await renderParent()
    fireEvent.change(screen.getByPlaceholderText('····'), { target: { value: '2345' } })
    await click(screen.getByRole('button', { name: '进入家长中心' }))
    expect(screen.getByText('学习概况')).toBeTruthy()
    expect(screen.getByText('选择教材')).toBeTruthy()
  })

  it('首次同步完成前不显示密码门，避免用本地旧密码误判', async () => {
    setupStore('2345', false)
    await renderParent()
    expect(screen.getByText('正在同步账号数据…')).toBeTruthy()
    expect(screen.queryByText('请输入家长密码')).toBeNull()
    expect(screen.queryByText('请设置家长中心密码')).toBeNull()
  })
})
