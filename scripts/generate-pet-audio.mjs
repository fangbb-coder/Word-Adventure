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
/** 英文台词 / 单词用英式儿童声，避免中文腔 */
const EN_VOICE = process.env.TTS_EN_VOICE ?? 'en-GB-MaisieNeural'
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

  // 食物台词（与 src/data/foods.ts 的 lines 顺序一一对应）
  { id: 'food-biscuit-1', text: '咔嚓咔嚓，饼干好脆呀！' },
  { id: 'food-biscuit-2', text: '小口小口吃，真香！' },
  { id: 'food-apple-1', text: '苹果甜甜的，好喜欢！' },
  { id: 'food-apple-2', text: '咬一口苹果，脆脆的！' },
  { id: 'food-blueberry-1', text: '蓝莓一颗一颗，酸甜酸甜的！' },
  { id: 'food-blueberry-2', text: '小小的蓝莓，好可爱呀！' },
  { id: 'food-carrot-1', text: '咔嚓！胡萝卜脆脆的！' },
  { id: 'food-carrot-2', text: '吃胡萝卜，眼睛亮晶晶！' },
  { id: 'food-cake-1', text: '哇，是蛋糕！太幸福了！' },
  { id: 'food-cake-2', text: '蛋糕软软的，甜甜的！' },
  { id: 'food-drumstick-1', text: '哇！是香喷喷的鸡腿！我要开动啦！' },
  { id: 'food-drumstick-2', text: '鸡腿油亮亮的，好香呀！' },

  // 英文感叹词（与 foods.ts 的 cheer 对应）
  { id: 'cheer-biscuit', text: 'Crunchy!', voice: EN_VOICE },
  { id: 'cheer-apple', text: 'Yummy!', voice: EN_VOICE },
  { id: 'cheer-blueberry', text: 'Sweet!', voice: EN_VOICE },
  { id: 'cheer-carrot', text: 'Crunch!', voice: EN_VOICE },
  { id: 'cheer-cake', text: 'Delicious!', voice: EN_VOICE },
  { id: 'cheer-drumstick', text: 'Yummy!', voice: EN_VOICE },

  // 食物英文单词（购买时朗读，教孩子认词）
  { id: 'word-biscuit', text: 'biscuit', voice: EN_VOICE },
  { id: 'word-apple', text: 'apple', voice: EN_VOICE },
  { id: 'word-blueberry', text: 'blueberry', voice: EN_VOICE },
  { id: 'word-carrot', text: 'carrot', voice: EN_VOICE },
  { id: 'word-cake', text: 'cake', voice: EN_VOICE },
  { id: 'word-drumstick', text: 'drumstick', voice: EN_VOICE },
]

function runTts(text, output, voice) {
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

async function ensureAudio(line) {
  const target = join(OUT_DIR, `${line.id}.mp3`)
  if (!FORCE) {
    const info = await stat(target).catch(() => null)
    if (info && info.size > 0) return 'skip'
  }
  const tmp = `${target}.tmp.mp3`
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await runTts(line.text, tmp, line.voice ?? VOICE)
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
