import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Textbook } from '../services/textbook'

vi.mock('../services/textbook', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/textbook')>()
  return { ...actual, loadTextbook: vi.fn() }
})

import { defaultTextbook, loadTextbook } from '../services/textbook'
import { useTextbook } from './textbookStore'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function textbook(id: string): Textbook {
  return { ...defaultTextbook(), id }
}

describe('教材切换请求竞态', () => {
  beforeEach(() => {
    vi.mocked(loadTextbook).mockReset()
    useTextbook.setState({ textbook: defaultTextbook(), loading: false, error: '' })
  })

  it('同一目标的并发调用共享请求，不重复加载', async () => {
    const pending = deferred<Textbook>()
    vi.mocked(loadTextbook).mockReturnValueOnce(pending.promise)

    const first = useTextbook.getState().selectTextbook('book-a')
    const second = useTextbook.getState().selectTextbook('book-a')
    expect(loadTextbook).toHaveBeenCalledTimes(1)

    pending.resolve(textbook('book-a'))
    await expect(first).resolves.toBe('selected')
    await expect(second).resolves.toBe('selected')
    expect(useTextbook.getState().textbook.id).toBe('book-a')
  })

  it('后选择的教材生效，先返回的旧响应不能覆盖', async () => {
    const older = deferred<Textbook>()
    const newer = deferred<Textbook>()
    vi.mocked(loadTextbook).mockImplementation((id) =>
      id === 'book-a' ? older.promise : newer.promise,
    )

    const first = useTextbook.getState().selectTextbook('book-a')
    const second = useTextbook.getState().selectTextbook('book-b')
    newer.resolve(textbook('book-b'))
    await expect(second).resolves.toBe('selected')

    older.resolve(textbook('book-a'))
    await expect(first).resolves.toBe('stale')
    expect(useTextbook.getState().textbook.id).toBe('book-b')
    expect(useTextbook.getState().loading).toBe(false)
  })

  it('加载失败保留旧词库并返回 error', async () => {
    vi.mocked(loadTextbook).mockRejectedValueOnce(new Error('missing'))
    const result = await useTextbook.getState().selectTextbook('book-missing')
    expect(result).toBe('error')
    expect(useTextbook.getState().textbook.id).toBe(defaultTextbook().id)
    expect(useTextbook.getState().error).toBe('missing')
  })
})
