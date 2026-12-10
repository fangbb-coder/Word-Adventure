// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createDefaultData, normalizeData } from './storage'

describe('库存数据归一化', () => {
  it('旧 vole 折算后超过单项上限时会收敛到 9999，避免同步被服务端拒绝', () => {
    const normalized = normalizeData({
      ...createDefaultData(),
      inventory: { vole: 8000, drumstick: 8000 },
    })

    expect(normalized.inventory).toEqual({ drumstick: 9999 })
  })

  it('单项库存不能超过 9999', () => {
    const normalized = normalizeData({
      ...createDefaultData(),
      inventory: { apple: 12000 },
    })

    expect(normalized.inventory.apple).toBe(9999)
  })
})
