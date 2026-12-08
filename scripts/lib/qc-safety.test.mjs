import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  DEFAULT_VISION_PROMPT,
  QC_SCHEMA_VERSION,
  manifestHash,
  sha256Text,
} from './qc-common.mjs'

const ROOT = process.cwd()
const SCRIPTS = path.join(ROOT, 'scripts')
const PROMPT_HASH = sha256Text(DEFAULT_VISION_PROMPT)
let dir

function hash(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2))
}
function makeImage(name, content) {
  const file = path.join(dir, 'images', name)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
  return file
}
function resultFor(file, status) {
  return {
    file: 'images/' + path.basename(file),
    hash: hash(file),
    status,
    text: status === 'text' ? 'BAD WORD' : '',
    promptHash: PROMPT_HASH,
  }
}
function writeReport(results, overrides = {}) {
  const entries = results.map((item) => ({ file: item.file, hash: item.hash }))
  const report = {
    schemaVersion: QC_SCHEMA_VERSION,
    runId: 'test-run',
    generatedAt: new Date().toISOString(),
    dir: 'images',
    promptHash: PROMPT_HASH,
    inputHash: manifestHash(entries),
    checked: results.length,
    failed: 0,
    complete: true,
    results,
    ...overrides,
  }
  writeJson(path.join(dir, 'report.json'), report)
  return report
}
function appendRecords(records) {
  const file = path.join(dir, 'data', 'qc-shard-0.jsonl')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.appendFileSync(file, records.map((record) => JSON.stringify(record) + '\n').join(''))
}
function record(result) {
  return {
    ...result,
    schemaVersion: QC_SCHEMA_VERSION,
    runId: 'test-run',
    judgedAt: new Date().toISOString(),
  }
}
function run(script, args) {
  return spawnSync(process.execPath, [path.join(SCRIPTS, script), ...args], {
    cwd: dir,
    encoding: 'utf8',
    windowsHide: true,
  })
}
function sweep(extra = []) {
  return run('sweep-text-artifacts.mjs', ['--dir', 'images', '--quar', 'quar', '--removed-out', 'removed.json', ...extra])
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-qc-safety-'))
})
afterEach(() => {
  if (dir && dir.startsWith(path.join(os.tmpdir(), 'wa-qc-safety-'))) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('sweep-text-artifacts safety', () => {
  it('dry-run 使用现有报告时不删图、不建隔离目录、不写清单', () => {
    const a = makeImage('a.webp', 'image-a')
    const b = makeImage('b.webp', 'image-b')
    const results = [resultFor(a, 'text'), resultFor(b, 'clean')]
    writeReport(results)
    const before = fs.readFileSync(path.join(dir, 'report.json'), 'utf8')
    const result = sweep(['--from-report', '--out', 'report.json'])
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('WOULD REMOVE')
    expect(fs.existsSync(a)).toBe(true)
    expect(fs.existsSync(b)).toBe(true)
    expect(fs.existsSync(path.join(dir, 'quar'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'removed.json'))).toBe(false)
    expect(fs.readFileSync(path.join(dir, 'report.json'), 'utf8')).toBe(before)
  })

  it('默认 dry-run 只在内存合并，不写报告或任何清理状态', () => {
    const a = makeImage('a.webp', 'image-a')
    const b = makeImage('b.webp', 'image-b')
    const results = [resultFor(a, 'text'), resultFor(b, 'clean')]
    appendRecords(results.map(record))
    const result = sweep(['--out', 'report.json'])
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('checked=2/2')
    expect(fs.existsSync(a)).toBe(true)
    expect(fs.existsSync(b)).toBe(true)
    expect(fs.existsSync(path.join(dir, 'report.json'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'quar'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'removed.json'))).toBe(false)
  })

  it('--apply 只删除 text，隔离并追加清单，且只摘除对应断点', () => {
    const a = makeImage('a.webp', 'image-a')
    const b = makeImage('b.webp', 'image-b')
    const results = [resultFor(a, 'text'), resultFor(b, 'clean')]
    const unrelated = {
      schemaVersion: QC_SCHEMA_VERSION,
      file: 'images/old.webp',
      hash: 'old-hash',
      promptHash: PROMPT_HASH,
      status: 'clean',
    }
    appendRecords([...results.map(record), unrelated])
    fs.writeFileSync(path.join(dir, 'removed.json'), JSON.stringify([{ key: 'history', file: 'history.webp' }]))
    const result = sweep(['--apply'])
    expect(result.status).toBe(0)
    expect(fs.existsSync(a)).toBe(false)
    expect(fs.existsSync(b)).toBe(true)
    expect(fs.readFileSync(path.join(dir, 'quar', 'a.webp'), 'utf8')).toBe('image-a')
    const removed = JSON.parse(fs.readFileSync(path.join(dir, 'removed.json'), 'utf8'))
    expect(removed).toHaveLength(2)
    expect(removed[0].key).toBe('history')
    expect(removed[1]).toMatchObject({ file: 'a.webp', hash: hash(path.join(dir, 'quar', 'a.webp')) })
    const records = fs.readFileSync(path.join(dir, 'data', 'qc-shard-0.jsonl'), 'utf8')
    expect(records).not.toContain('images/a.webp')
    expect(records).toContain('images/b.webp')
    expect(records).toContain('images/old.webp')
  })

  it('图片内容在报告生成后变化时拒绝删除', () => {
    const a = makeImage('a.webp', 'image-a')
    const b = makeImage('b.webp', 'image-b')
    const results = [resultFor(a, 'text'), resultFor(b, 'clean')]
    writeReport(results)
    fs.writeFileSync(a, 'changed-after-report')
    const result = sweep(['--from-report', '--out', 'report.json'])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('inputHash')
    expect(fs.existsSync(a)).toBe(true)
    expect(fs.existsSync(path.join(dir, 'quar'))).toBe(false)
  })

  it('未完整判定的报告不能用于删除', () => {
    const a = makeImage('a.webp', 'image-a')
    const b = makeImage('b.webp', 'image-b')
    const results = [resultFor(a, 'text'), resultFor(b, 'clean')]
    writeReport(results, { complete: false, failed: 1, checked: 1 })
    const result = sweep(['--from-report', '--out', 'report.json'])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('未完整覆盖')
    expect(fs.existsSync(a)).toBe(true)
  })
})

describe('restore-clean-keys safety', () => {
  function quarantineImage(name, content) {
    const file = path.join(dir, 'quar', name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
    return file
  }
  function quarResult(file, status) {
    return {
      file: 'quar/' + path.basename(file),
      hash: hash(file),
      status,
      text: status === 'text' ? 'BAD' : '',
    }
  }
  function restore(extra = []) {
    return run('restore-clean-keys.mjs', ['--report', 'report.json', '--quar', 'quar', '--dir', 'images', ...extra])
  }

  it('默认 dry-run 不复制；--apply 只恢复明确 clean 且目标不存在的文件', () => {
    const clean = quarantineImage('clean.webp', 'clean-image')
    const text = quarantineImage('text.webp', 'text-image')
    const results = [quarResult(clean, 'clean'), quarResult(text, 'text')]
    writeReport(results, { dir: 'quar' })
    const dry = restore()
    expect(dry.status).toBe(0)
    expect(fs.existsSync(path.join(dir, 'images', 'clean.webp'))).toBe(false)
    const applied = restore(['--apply'])
    expect(applied.status).toBe(0)
    expect(fs.readFileSync(path.join(dir, 'images', 'clean.webp'), 'utf8')).toBe('clean-image')
    expect(fs.existsSync(path.join(dir, 'images', 'text.webp'))).toBe(false)
  })

  it('隔离文件哈希变化后拒绝恢复', () => {
    const clean = quarantineImage('clean.webp', 'clean-image')
    const text = quarantineImage('text.webp', 'text-image')
    const results = [quarResult(clean, 'clean'), quarResult(text, 'text')]
    writeReport(results, { dir: 'quar' })
    fs.writeFileSync(clean, 'changed')
    const result = restore(['--apply'])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('inputHash')
    expect(fs.existsSync(path.join(dir, 'images', 'clean.webp'))).toBe(false)
  })

  it('拒绝按旧 bad 名单反推 clean', () => {
    const result = restore(['--bad-from-log', 'qc-run.log'])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('已移除')
  })
})
