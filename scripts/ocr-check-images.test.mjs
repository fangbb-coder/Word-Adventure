import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const ROOT = process.cwd()
let dir

function writeFakeCli(_mode) {
  const bin = path.join(dir, 'bin')
  fs.mkdirSync(bin, { recursive: true })
  fs.writeFileSync(path.join(bin, 'fake.cjs'), `
const mode = process.env.FAKE_OCR_MODE
if (mode === 'failure') { console.error('simulated OCR outage'); process.exit(7) }
if (mode === 'malformed') { process.stdout.write(JSON.stringify({ texts: 'not-an-array' })); process.exit(0) }
const names = process.env.FAKE_OCR_NAMES.split(',')
process.stdout.write(JSON.stringify({ texts: names }))
`)
  fs.writeFileSync(path.join(bin, 'mcode-tools.cmd'), '@echo off\r\n"%NODE_EXE%" "%~dp0fake.cjs" %*\r\n')
}

function run(mode, names = '') {
  const images = path.join(dir, 'images')
  const out = path.join(dir, 'report.json')
  const result = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'ocr-check-images.mjs'), '--dir', images, '--out', out], {
    cwd: dir,
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      PATH: path.join(dir, 'bin') + path.delimiter + process.env.PATH,
      NODE_EXE: process.execPath,
      FAKE_OCR_MODE: mode,
      FAKE_OCR_NAMES: names,
    },
  })
  return { result, out, images }
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-ocr-safety-'))
  fs.mkdirSync(path.join(dir, 'images'), { recursive: true })
})
afterEach(() => {
  if (dir && dir.startsWith(path.join(os.tmpdir(), 'wa-ocr-safety-'))) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe.runIf(process.platform === 'win32')('ocr-check-images failure semantics', () => {
  it('完整成功时原子写报告，text/clean 分开计数且不遗留参数文件', () => {
    fs.writeFileSync(path.join(dir, 'images', 'a.webp'), 'image-a')
    fs.writeFileSync(path.join(dir, 'images', 'b.webp'), 'image-b')
    writeFakeCli('success')
    const { result, out } = run('success', 'HELLO')
    expect(result.status).toBe(0)
    const report = JSON.parse(fs.readFileSync(out, 'utf8'))
    expect(report).toMatchObject({ checked: 2, total: 2, failed: 0, complete: true })
    expect(report.hits).toHaveLength(2)
    expect(report.results.map((item) => item.status)).toEqual(['text', 'text'])
    expect(fs.readdirSync(path.join(dir, 'data'))).toEqual([])
  })

  it('OCR 调用失败时失败计数非 0 且进程退出 1', () => {
    fs.writeFileSync(path.join(dir, 'images', 'a.webp'), 'image-a')
    writeFakeCli('failure')
    const { result, out } = run('failure')
    expect(result.status).toBe(1)
    const report = JSON.parse(fs.readFileSync(out, 'utf8'))
    expect(report).toMatchObject({ checked: 0, total: 1, failed: 1, complete: false })
    expect(report.results[0].status).toBe('error')
    expect(report.hits).toEqual([])
  })

  it('响应结构错误不能被当作 clean', () => {
    fs.writeFileSync(path.join(dir, 'images', 'a.webp'), 'image-a')
    writeFakeCli('malformed')
    const { result, out } = run('malformed')
    expect(result.status).toBe(1)
    const report = JSON.parse(fs.readFileSync(out, 'utf8'))
    expect(report).toMatchObject({ checked: 0, failed: 1, complete: false })
    expect(report.results[0].error).toContain('texts')
  })

  it('空目录不是成功，退出 2 且不生成报告', () => {
    writeFakeCli('success')
    const { result, out } = run('success')
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('空输入')
    expect(fs.existsSync(out)).toBe(false)
  })
})
