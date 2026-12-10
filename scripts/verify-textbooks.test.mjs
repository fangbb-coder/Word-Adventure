import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

describe('verify-textbooks 回归门禁', () => {
  it(
    '教材索引、封面、词表、媒体自洽时退出码为 0',
    () => {
      const result = spawnSync(process.execPath, [join(ROOT, 'scripts', 'verify-textbooks.mjs')], {
        cwd: ROOT,
        encoding: 'utf8',
        windowsHide: true,
      })

      expect(result.status).toBe(0)
    },
    30000,
  )
})
