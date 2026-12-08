#!/usr/bin/env node
// 对一批图片做 OCR 文字检测，输出含文字的图片清单。
// 用途：插画铁律「画面里不能出现文字」（拼写题等于送答案）。
// 走 mcode-tools connector__tencentdocs__ocr.extract（image_base64，单张 ≤10MB）。
// 上传/OCR/响应解析失败均计为未判定，进程以非 0 退出，不能把失败当 clean。
// 用法:
//   node scripts/ocr-check-images.mjs <file-or-dir> [...]        单张/目录
//   node scripts/ocr-check-images.mjs --dir <dir> --out <json>   批量
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { atomicWriteJson, makeFileEntry, manifestHash } from './lib/qc-common.mjs'

const args = process.argv.slice(2)
const opt = (n, d) => {
  const i = args.indexOf('--' + n)
  return i >= 0 && args[i + 1] ? args[i + 1] : d
}
const OCR_SCHEMA_VERSION = 1
const limit = Number.parseInt(opt('limit', '999999'), 10)
if (!Number.isInteger(limit) || limit <= 0) {
  console.error('--limit 必须是正整数')
  process.exit(2)
}

function ocrOne(file, argFile) {
  const b64 = fs.readFileSync(file).toString('base64')
  fs.mkdirSync(path.dirname(argFile), { recursive: true })
  fs.writeFileSync(argFile, JSON.stringify({ image_base64: b64, extract_type: 'basic' }), 'utf8')
  try {
    const out = execFileSync('mcode-tools', ['connector', 'call', 'connector__tencentdocs__ocr.extract', '--args-file', argFile], {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
      shell: process.platform === 'win32' ? 'cmd.exe' : false,
    })
    const j = JSON.parse(out)
    const rawTexts = j.texts ?? j.result?.texts ?? j.data?.texts
    if (!Array.isArray(rawTexts)) throw new Error('OCR 响应缺少 texts 数组')
    const texts = rawTexts.map((item) => {
      if (typeof item === 'string' || typeof item === 'number') return String(item)
      if (item && typeof item.text === 'string') return item.text
      throw new Error('OCR 响应包含无法识别的 texts 项')
    }).map((text) => text.trim()).filter(Boolean)
    // OCR 常把纹理误识别为字符，用可打印 ASCII 比例过滤噪声。
    const real = texts.filter((text) => {
      const alnum = (text.match(/[A-Za-z0-9]/g) || []).length
      return alnum >= 2 && text.length <= 40
    })
    return { ok: true, texts: real, all: texts }
  } catch (error) {
    const detail = String(error && error.stdout ? error.stdout : (error && error.stderr) || (error && error.message) || error)
    return { ok: false, texts: [], error: detail.slice(0, 500) }
  }
}

const exts = new Set(['.webp', '.png', '.jpg', '.jpeg'])
const dirMode = opt('dir', '')
let files = []
if (dirMode) {
  if (!fs.existsSync(dirMode) || !fs.statSync(dirMode).isDirectory()) {
    console.error('目录不存在：' + dirMode)
    process.exit(2)
  }
  files = fs.readdirSync(dirMode)
    .filter((name) => exts.has(path.extname(name).toLowerCase()))
    .sort()
    .map((name) => path.resolve(dirMode, name))
} else {
  const inputs = args.filter((arg) => !arg.startsWith('--'))
  for (const input of inputs) {
    if (!fs.existsSync(input) || !fs.statSync(input).isFile()) {
      console.error('输入文件不存在：' + input)
      process.exit(2)
    }
    if (!exts.has(path.extname(input).toLowerCase())) continue
    files.push(path.resolve(input))
  }
}
files = [...new Set(files)].slice(0, limit)
if (!files.length) {
  console.error('没有找到可检查的图片；空输入不能视为 OCR 通过')
  process.exit(2)
}

const argFile = path.resolve('data', '.ocr-args-' + process.pid + '-' + randomUUID() + '.json')
const entries = files.map((file) => ({ abs: file, ...makeFileEntry(file) }))
const results = []
const hits = []
let i = 0
function removeArgsFile() {
  try { fs.unlinkSync(argFile) } catch (error) { if (error.code !== 'ENOENT') throw error }
}

try {
  for (const entry of entries) {
    const result = ocrOne(entry.abs, argFile)
    i++
    if (!result.ok) {
      console.log('[' + i + '/' + files.length + '] ERR', entry.file, result.error)
      results.push({ file: entry.file, hash: entry.hash, status: 'error', error: result.error })
      continue
    }
    if (result.texts.length) {
      hits.push({ file: entry.file, hash: entry.hash, texts: result.texts })
      console.log('[' + i + '/' + files.length + '] TEXT', path.basename(entry.file), JSON.stringify(result.texts).slice(0, 120))
    } else {
      console.log('[' + i + '/' + files.length + '] clean', path.basename(entry.file))
    }
    results.push({ file: entry.file, hash: entry.hash, status: result.texts.length ? 'text' : 'clean', texts: result.texts })
  }
} catch (error) {
  removeArgsFile()
  throw error
}
removeArgsFile()

const failed = results.filter((item) => item.status === 'error').length
const report = {
  schemaVersion: OCR_SCHEMA_VERSION,
  generatedAt: new Date().toISOString(),
  inputHash: manifestHash(entries),
  checked: results.length - failed,
  total: files.length,
  failed,
  complete: failed === 0,
  hits,
  results,
}
const outFile = opt('out', '')
if (outFile) {
  atomicWriteJson(outFile, report)
  console.log('\nwrote ' + outFile + '  checked=' + report.checked + '  failed=' + failed + '  withText=' + hits.length)
} else {
  console.log('\nchecked=' + report.checked + '  failed=' + failed + '  withText=' + hits.length)
}
if (failed) process.exitCode = 1
