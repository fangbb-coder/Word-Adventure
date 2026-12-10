// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onNetworkReconnect } from './sync'

describe('网络恢复同步重试', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('浏览器触发 online 事件时会通知调用方重试同步', () => {
    const handler = vi.fn()
    const unsubscribe = onNetworkReconnect(handler)

    window.dispatchEvent(new Event('online'))

    expect(handler).toHaveBeenCalledTimes(1)
    unsubscribe()
    window.dispatchEvent(new Event('online'))
    expect(handler).toHaveBeenCalledTimes(1)
  })
})
