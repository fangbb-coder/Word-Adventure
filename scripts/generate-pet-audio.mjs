#!/usr/bin/env node
/**
 * 为小狐狸台词批量生成女童声发音（mp3）。
 *
 * 宠物台词原先走 Web Speech API 实时合成，不同设备音色不一致、部分设备
 * 没有中文语音，且英文 "Yummy！" 用中文腔朗读很怪。这里把台词预生成
 * 为静态文件，前端优先播放音频，加载失败才回退 Web Speech。
 *
 * 女童声：zh-CN-XiaoyiNeural（Female, Cartoon, Lively）
 *
 * 依赖：Python 3 + edge-tts（pip install edge-tts）
 * 用法：node scripts/generate-pet-audio.mjs [--force]
 */
import { spawn } from 'node:child_process'
import { mkdir, rename, stat, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = join(ROOT, 'public/assets/audio/pet')
const PYTHON = process.env.PYTHON ?? 'python'
const VOICE = process.env.TTS_VOICE ?? 'zh-CN-XiaoyiNeural'
const RATE = process.env.TTS_RATE ?? '+5%'
const FORCE = process.argv.includes('--force')

/** 小狐狸所有会显示的台词：id 即输出文件名（不含扩展名），text 为朗读文本 */
const LINES = [
  { id: 'feed-ok-1', text: '谢谢你的食物，真好吃呀！' },
  { id: 'feed-ok-2', text: 'Yummy！' },
  { id: 'feed-ok-3', text: '太好吃了！' },
  { id: 'feed-ok-4', text: '谢谢投喂，真香！' },
  { id: 'feed-ok-5', text: '这是我今天最开心的事！' },
  { id: 'feed-full-1', text: '我吃饱了，谢谢！' },
  { id: 'feed-full-2', text: '肚子圆滚滚的，等会儿再喂我吧！' },
  { id: 'feed-no-coins', text: '金币不够啦，去完成关卡赚金币吧。' },
]

function runTts(text, output) {
  return new Promise((resolve, reject) => {
    const args = [
      '-m',
      'edge_tts',
      '--voice',
      VOICE,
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

async function ensureAudio(line) {
  const target = join(OUT_DIR, `${line.id}.mp3`)
  if (!FORCE) {
    const info = await stat(target).catch(() => null)
    if (info && info.size > 0) return 'skip'
  }
  const tmp = `${target}.tmp.mp3`
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await runTts(line.text, tmp)
      await rename(tmp, target)
      return 'created'
    } catch (error) {
      await unlink(tmp).catch(() => {})
      if (attempt === 3) throw new Error(`${line.id} (${line.text}): ${error.message}`)
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt))
    }
  }
  return 'failed'
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true })
  console.log(`共 ${LINES.length} 条台词，voice=${VOICE}，输出到 public/assets/audio/pet`)

  let created = 0
  let skipped = 0
  const failed = []
  for (const line of LINES) {
    try {
      const result = await ensureAudio(line)
      if (result === 'created') {
        created += 1
        console.log(`✓ ${line.id}`)
      } else {
        skipped += 1
      }
    } catch (error) {
      failed.push(line.id)
      console.error(`✗ ${error.message}`)
    }
  }

  console.log(`完成：新增 ${created}，跳过 ${skipped}，失败 ${failed.length}`)
  if (failed.length > 0) {
    console.error(`失败台词：${failed.join(', ')}`)
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
