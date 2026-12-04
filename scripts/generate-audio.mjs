#!/usr/bin/env node
/**
 * 为内置词库批量生成英语发音（mp3）。
 *
 * 移动端浏览器（尤其微信内置浏览器 / Android WebView）经常没有可用的
 * Web Speech 英语语音，因此把发音预生成为静态文件，前端优先播放音频。
 *
 * 依赖：Python 3 + edge-tts（pip install edge-tts）
 * 用法：node scripts/generate-audio.mjs [--force]
 */
import { spawn } from 'node:child_process'
import { mkdir, readFile, rename, stat, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const WORDS_FILE = join(ROOT, 'src/data/words.ts')
const OUT_DIR = join(ROOT, 'public/assets/audio')
const PYTHON = process.env.PYTHON ?? 'python'
const VOICE = process.env.TTS_VOICE ?? 'en-GB-SoniaNeural'
const RATE = process.env.TTS_RATE ?? '-15%'
const FORCE = process.argv.includes('--force')

/** 个别词的特殊读法 */
const SPOKEN = {
  pe: 'P E',
}

/** 个别词单独指定音色：their 用默认音色发音不清，换 Libby 重录；批量重建时保持不回落 */
const VOICE_OVERRIDE = {
  their: 'en-GB-LibbyNeural',
}

const ENTRY_RE = /\{\s*id: '([^']+)',\s*word: '([^']+)'/g

async function loadWords() {
  const source = await readFile(WORDS_FILE, 'utf8')
  const entries = []
  for (const match of source.matchAll(ENTRY_RE)) {
    entries.push({ id: match[1], word: match[2] })
  }
  if (entries.length === 0) throw new Error('未从 words.ts 解析到任何词条')
  return entries
}

function runTts(text, output, voice = VOICE) {
  return new Promise((resolve, reject) => {
    const args = [
      '-m',
      'edge_tts',
      '--voice',
      voice,
      `--rate=${RATE}`,
      '--text',
      text,
      '--write-media',
      output,
    ]
    const child = spawn(PYTHON, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(stderr.trim() || `edge-tts 退出码 ${code}`))
    })
  })
}

async function ensureAudio(entry) {
  const target = join(OUT_DIR, `${entry.id}.mp3`)
  if (!FORCE) {
    const info = await stat(target).catch(() => null)
    if (info && info.size > 0) return 'skip'
  }
  const tmp = `${target}.tmp.mp3`
  const text = SPOKEN[entry.id] ?? entry.word
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await runTts(text, tmp, VOICE_OVERRIDE[entry.id] ?? VOICE)
      await rename(tmp, target)
      return 'created'
    } catch (error) {
      await unlink(tmp).catch(() => {})
      if (attempt === 3) throw new Error(`${entry.id} (${text}): ${error.message}`)
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt))
    }
  }
  return 'failed'
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  const entries = await loadWords()
  console.log(`共 ${entries.length} 个词条，输出到 public/assets/audio`)

  let created = 0
  let skipped = 0
  const failed = []
  for (const [index, entry] of entries.entries()) {
    try {
      const result = await ensureAudio(entry)
      if (result === 'created') created += 1
      else skipped += 1
    } catch (error) {
      failed.push(entry.id)
      console.error(`✗ ${error.message}`)
    }
    if ((index + 1) % 20 === 0 || index === entries.length - 1) {
      console.log(`进度 ${index + 1}/${entries.length}`)
    }
  }

  console.log(`完成：新增 ${created}，跳过 ${skipped}，失败 ${failed.length}`)
  if (failed.length > 0) {
    console.error(`失败词条：${failed.join(', ')}`)
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
