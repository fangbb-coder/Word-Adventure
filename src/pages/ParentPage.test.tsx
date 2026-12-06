import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

// 同步与语音在测试里不需要真的请求/播放
vi.mock('../services/sync', () => ({
  fetchRemote: vi.fn(async () => ({ status: 'empty' as const })),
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

// 教材索引在测试里用空表；loadTextbook 记录被请求的教材 id
vi.mock('../services/textbook', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/textbook')>()
  return {
    ...actual,
    loadTextbookIndex: vi.fn(async () => []),
    loadTextbook: vi.fn(async (id: string) => {
      const base = actual.defaultTextbook()
      return { ...base, id, meta: { ...base.meta, id } }
    }),
  }
})

import ParentPage from './ParentPage'
import { createDefaultData } from '../services/storage'
import { loadTextbook } from '../services/textbook'
import { useGame } from '../store/gameStore'

const user = { username: 'kid', role: 'user' as const }

/** 摆好账号状态：密码、是否设过密码、是否已完成首次同步 */
function setupStore(options: {
  pin: string
  parentPinSet?: boolean
  hydrated?: boolean
}): void {
  const base = createDefaultData()
  useGame.setState({
    ...base,
    settings: { ...base.settings, pin: options.pin, parentPinSet: options.parentPinSet },
    syncStatus: 'idle',
    hydrated: options.hydrated ?? true,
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
  vi.mocked(loadTextbook).mockClear()
  // 导入备份前有二次确认，测试里默认同意
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('家长中心密码门', () => {
  it('没设过密码时提示设置，并挡住宿材选择', async () => {
    setupStore({ pin: '', parentPinSet: false })
    await renderParent()
    expect(screen.getByText('请设置家长中心密码')).toBeTruthy()
    expect(screen.getByPlaceholderText('请输入4个数字')).toBeTruthy()
    expect(screen.getByRole('button', { name: '设置密码并进入家长中心' })).toBeTruthy()
    // 教材选择必须等密码通过之后才能操作
    expect(screen.queryByText('选择教材')).toBeNull()
    expect(screen.queryByText('学习概况')).toBeNull()
  })

  it('输入 4 位数字密码后设置成功并进入家长中心', async () => {
    setupStore({ pin: '', parentPinSet: false })
    await renderParent()
    fireEvent.change(screen.getByPlaceholderText('请输入4个数字'), { target: { value: '2345' } })
    await click(screen.getByRole('button', { name: '设置密码并进入家长中心' }))
    expect(screen.getByText('学习概况')).toBeTruthy()
    expect(screen.getByText('选择教材')).toBeTruthy()
    expect(useGame.getState().settings.pin).toBe('2345')
    expect(useGame.getState().settings.parentPinSet).toBe(true)
  })

  it('1234 也可以被设成家长密码', async () => {
    setupStore({ pin: '', parentPinSet: false })
    await renderParent()
    fireEvent.change(screen.getByPlaceholderText('请输入4个数字'), { target: { value: '1234' } })
    await click(screen.getByRole('button', { name: '设置密码并进入家长中心' }))
    expect(screen.getByText('学习概况')).toBeTruthy()
    expect(useGame.getState().settings.pin).toBe('1234')
    // 标记位写上后，1234 才不会被当成「未设置」
    expect(useGame.getState().settings.parentPinSet).toBe(true)
  })

  it('不足 4 位给出提示且不进入家长中心', async () => {
    setupStore({ pin: '', parentPinSet: false })
    await renderParent()
    fireEvent.change(screen.getByPlaceholderText('请输入4个数字'), { target: { value: '23' } })
    await click(screen.getByRole('button', { name: '设置密码并进入家长中心' }))
    expect(screen.getByText('请输入4个数字')).toBeTruthy()
    expect(screen.queryByText('学习概况')).toBeNull()
    expect(useGame.getState().settings.pin).toBe('')
  })

  it('已设过密码时改为输入密码，不再出现设置入口', async () => {
    setupStore({ pin: '2345', parentPinSet: true })
    await renderParent()
    expect(screen.getByText('请输入家长密码')).toBeTruthy()
    expect(screen.queryByText('请设置家长中心密码')).toBeNull()
    expect(screen.getByRole('button', { name: '进入家长中心' })).toBeTruthy()
    expect(screen.queryByText('选择教材')).toBeNull()
  })

  it('老数据没有设置标记时：旧默认密码 1234 视为未设置，其它密码视为已设置', async () => {
    setupStore({ pin: '1234' })
    await renderParent()
    expect(screen.getByText('请设置家长中心密码')).toBeTruthy()
  })

  it('密码错误时提示重试且不进入家长中心', async () => {
    setupStore({ pin: '2345', parentPinSet: true })
    await renderParent()
    fireEvent.change(screen.getByPlaceholderText('····'), { target: { value: '1111' } })
    await click(screen.getByRole('button', { name: '进入家长中心' }))
    expect(screen.getByText('密码不正确，请重试')).toBeTruthy()
    expect(screen.queryByText('学习概况')).toBeNull()
  })

  it('密码正确才进入家长中心并解锁教材选择', async () => {
    setupStore({ pin: '2345', parentPinSet: true })
    await renderParent()
    fireEvent.change(screen.getByPlaceholderText('····'), { target: { value: '2345' } })
    await click(screen.getByRole('button', { name: '进入家长中心' }))
    expect(screen.getByText('学习概况')).toBeTruthy()
    expect(screen.getByText('选择教材')).toBeTruthy()
  })

  it('首次同步完成前不显示密码门，避免用本地旧密码误判', async () => {
    setupStore({ pin: '2345', parentPinSet: true, hydrated: false })
    await renderParent()
    expect(screen.getByText('正在同步账号数据…')).toBeTruthy()
    expect(screen.queryByText('请输入家长密码')).toBeNull()
    expect(screen.queryByText('请设置家长中心密码')).toBeNull()
  })
})

describe('备份导入', () => {
  it('导入后恢复教材与起始单元，并重新加载对应词库', async () => {
    setupStore({ pin: '2345', parentPinSet: true })
    const { container } = await renderParent()
    // 进入家长中心
    fireEvent.change(screen.getByPlaceholderText('····'), { target: { value: '2345' } })
    await click(screen.getByRole('button', { name: '进入家长中心' }))

    const base = createDefaultData()
    const backup = {
      ...base,
      updatedAt: '2026-01-01T00:00:00.000Z',
      settings: {
        ...base.settings,
        pin: '8888',
        parentPinSet: true,
        textbookId: 'book-x',
        startUnit: 4,
      },
    }
    const file = new File([JSON.stringify({ exportedAt: '2026-01-01T00:00:00.000Z', data: backup })], 'backup.json', {
      type: 'application/json',
    })
    const fileInput = container.querySelector('input[type="file"][accept*="json"]') as HTMLInputElement
    expect(fileInput).toBeTruthy()
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [file] } })
    })

    // 教材与起始单元跟着备份恢复
    expect(useGame.getState().settings.textbookId).toBe('book-x')
    expect(useGame.getState().settings.startUnit).toBe(4)
    // 备份里带的密码不采纳：导入后强制重置
    expect(useGame.getState().settings.pin).toBe('')
    expect(useGame.getState().settings.parentPinSet).toBe(false)
    // 对应词库被重新加载，进度才对得上
    expect(vi.mocked(loadTextbook)).toHaveBeenCalledWith('book-x')
    // 家长中心重新上锁，并提示密码已重置
    expect(screen.getByText('请设置家长中心密码')).toBeTruthy()
    expect(
      screen.getByText('备份已导入，学习数据与教材设置已恢复；家长中心密码已重置，请重新设置'),
    ).toBeTruthy()
  })

  it('导入前会二次确认，取消则不改动任何数据', async () => {
    setupStore({ pin: '2345', parentPinSet: true })
    const { container } = await renderParent()
    fireEvent.change(screen.getByPlaceholderText('····'), { target: { value: '2345' } })
    await click(screen.getByRole('button', { name: '进入家长中心' }))

    // 家长点「取消」
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    const base = createDefaultData()
    const backup = { ...base, settings: { ...base.settings, textbookId: 'book-y' } }
    const file = new File([JSON.stringify({ exportedAt: '2026-01-01T00:00:00.000Z', data: backup })], 'backup.json', {
      type: 'application/json',
    })
    const fileInput = container.querySelector('input[type="file"][accept*="json"]') as HTMLInputElement
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [file] } })
    })

    expect(screen.getByText('已取消导入')).toBeTruthy()
    expect(useGame.getState().settings.textbookId).not.toBe('book-y')
    expect(vi.mocked(loadTextbook)).not.toHaveBeenCalledWith('book-y')
  })
})

describe('备份导出', () => {
  it('导出文件里不含家长中心密码，并带上来源与导出时间', async () => {
    setupStore({ pin: '2345', parentPinSet: true })
    let captured: Blob | null = null
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: (blob: Blob) => {
        captured = blob
        return 'blob:mock'
      },
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: () => {},
    })
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {})
    try {
      await renderParent()
      fireEvent.change(screen.getByPlaceholderText('····'), { target: { value: '2345' } })
      await click(screen.getByRole('button', { name: '进入家长中心' }))
      await click(screen.getByRole('button', { name: '导出备份' }))

      expect(captured).toBeTruthy()
      const payload = JSON.parse(await (captured as unknown as Blob).text())
      // 密码不随备份导出
      expect(payload.data.settings.pin).toBe('')
      expect(payload.data.settings.parentPinSet).toBe(false)
      // 备份带上来源、账号与导出时间
      expect(payload.username).toBe('kid')
      expect(payload.source).toBeTruthy()
      expect(payload.exportedAt).toBeTruthy()
      expect(screen.getByText(/备份已导出/)).toBeTruthy()
    } finally {
      Object.defineProperty(URL, 'createObjectURL', {
        configurable: true,
        writable: true,
        value: originalCreate,
      })
      Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        writable: true,
        value: originalRevoke,
      })
      clickSpy.mockRestore()
    }
  })
})
