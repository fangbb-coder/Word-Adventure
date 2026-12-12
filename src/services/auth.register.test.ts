// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { register } from './auth'

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

function response(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

describe('注册服务', () => {
  it('调用独立注册接口并携带同源安全请求头', async () => {
    const fetchMock = vi.fn(async () => response(201, { user: { username: 'child01', role: 'user' } }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(register('child01', 'abc123')).resolves.toEqual({
      ok: true,
      user: { username: 'child01', role: 'user' },
    })
    expect(fetchMock).toHaveBeenCalledWith('/api/register', expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'word-adventure' },
      body: JSON.stringify({ username: 'child01', password: 'abc123' }),
    }))
  })

  it('区分每日限制、格式错误、注册拒绝和离线', async () => {
    const cases = [
      [429, 'daily-limit'],
      [400, 'invalid-password'],
      [409, 'rejected'],
    ] as const
    for (const [status, reason] of cases) {
      vi.stubGlobal('fetch', vi.fn(async () => response(status, { error: 'failed' })))
      await expect(register('child01', 'abc123')).resolves.toEqual({ ok: false, reason })
    }
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    await expect(register('child01', 'abc123')).resolves.toEqual({ ok: false, reason: 'offline' })
  })
})
