// 教材数据校验：索引、词表、关卡、发音文件、插画文件必须自洽。
// 所有媒体检查大小与格式；图片做实际像素解码抽检，音频校验 MP3 帧结构。
// 有 ffprobe 时额外做音频解码抽检；--require-decode 可把缺少 ffprobe 或解码失败视为失败。
// 任一断言失败即以非 0 退出码结束，可直接作为回归门禁。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import sharp from 'sharp'

const ROOT = process.cwd()
const DATA_DIR = join(ROOT, 'public', 'data', 'textbooks')
const AUDIO_DIR = join(ROOT, 'public', 'assets', 'audio')
const COVER_DIR = join(ROOT, 'public', 'assets', 'textbooks')
const PUBLIC_DIR = join(ROOT, 'public')
const DEFAULT_ID = 'be6e00c8-0068-8453-927f-646f6f753a5a'
const DECODE_ALL = process.argv.includes('--decode-all')
const REQUIRE_DECODE = process.argv.includes('--require-decode')
const MIN_AUDIO_BYTES = 1024
const MIN_IMAGE_BYTES = 512
const SAMPLE_TARGET = 64

const failures = []
const warnings = []
function check(cond, msg) {
  if (!cond) failures.push(msg)
}
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    failures.push(file + ' JSON 解析失败：' + (error && error.message || error))
    return null
  }
}
function inside(base, target) {
  const rel = relative(base, target)
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !resolve(target).startsWith('..'))
}
function hasJpegMagic(buf) {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
}
function hasPngMagic(buf) {
  return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
}
function hasWebpMagic(buf) {
  return buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP'
}
function checkImageMagic(file) {
  const buf = readFileSync(file)
  const ext = file.toLowerCase().split('.').pop()
  const ok = ext === 'jpg' || ext === 'jpeg'
    ? hasJpegMagic(buf)
    : ext === 'png'
      ? hasPngMagic(buf)
      : ext === 'webp' && hasWebpMagic(buf)
  check(ok, file + ' 图片魔数与扩展名不一致或文件截断')
}

const BITRATE_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0]
const BITRATE_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0]
const SAMPLE_RATES = [44100, 48000, 32000]

/** 遍历 MP3 音频帧，能识别残缺尾帧；允许 ID3v1 和全 0 填充。 */
function checkMp3Structure(file) {
  const buf = readFileSync(file)
  let offset = 0
  if (buf.length >= 10 && buf.toString('ascii', 0, 3) === 'ID3') {
    const size = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f)
    offset = 10 + size + ((buf[5] & 0x10) ? 10 : 0)
  }
  let frames = 0
  while (offset + 4 <= buf.length) {
    if (buf[offset] === 0 && buf.subarray(offset).every((value) => value === 0)) break
    if (offset + 128 === buf.length && buf.toString('ascii', offset, offset + 3) === 'TAG') break
    const b1 = buf[offset + 1]
    const b2 = buf[offset + 2]
    if (buf[offset] !== 0xff || (b1 & 0xe0) !== 0xe0) {
      failures.push(file + ' 第 ' + frames + ' 帧后不是有效 MPEG 帧同步')
      return
    }
    const versionBits = (b1 >> 3) & 0x03
    const layerBits = (b1 >> 1) & 0x03
    const bitrateIndex = (b2 >> 4) & 0x0f
    const sampleRateIndex = (b2 >> 2) & 0x03
    if (versionBits === 1 || layerBits !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || sampleRateIndex === 3) {
      failures.push(file + ' 含不支持或非法的 MP3 帧头（仅校验 Layer III）')
      return
    }
    const bitrate = (versionBits === 3 ? BITRATE_V1_L3 : BITRATE_V2_L3)[bitrateIndex] * 1000
    const sampleRate = SAMPLE_RATES[sampleRateIndex] >> (versionBits === 3 ? 0 : 1)
    const padding = (b2 >> 1) & 0x01
    const frameLength = versionBits === 3
      ? Math.floor(144 * bitrate / sampleRate) + padding
      : Math.floor(72 * bitrate / sampleRate) + padding
    if (frameLength < 4 || offset + frameLength > buf.length) {
      failures.push(file + ' MP3 第 ' + frames + ' 帧不完整或长度非法')
      return
    }
    offset += frameLength
    frames++
  }
  check(frames > 0, file + ' 没有有效 MP3 音频帧')
}

function ffprobeAvailable() {
  const command = process.env.FFPROBE_PATH || 'ffprobe'
  const result = spawnSync(command, ['-version'], { encoding: 'utf8', windowsHide: true })
  return !result.error && result.status === 0 ? command : null
}
function checkAudioDecode(file, command) {
  const result = spawnSync(command, [
    '-v', 'error', '-count_frames', '-select_streams', 'a:0',
    '-show_entries', 'stream=codec_name,nb_read_frames', '-of', 'json', file,
  ], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, windowsHide: true })
  if (result.error || result.status !== 0) {
    failures.push(file + ' ffprobe 解码失败：' + String(result.error?.message || result.stderr || result.stdout || '').slice(0, 300))
    return
  }
  try {
    const parsed = JSON.parse(result.stdout)
    const stream = parsed.streams?.[0]
    check(!!stream?.codec_name && Number(stream.nb_read_frames) > 0, file + ' 未解码出音频帧')
  } catch (error) {
    failures.push(file + ' ffprobe 输出无法解析：' + error.message)
  }
}
function sampleIndexes(total) {
  if (DECODE_ALL || total <= SAMPLE_TARGET) return new Set(Array.from({ length: total }, (_, i) => i))
  const indexes = new Set([0, total - 1])
  const step = total / SAMPLE_TARGET
  for (let i = 1; i < SAMPLE_TARGET; i++) indexes.add(Math.floor(i * step))
  return indexes
}

const index = readJson(join(DATA_DIR, 'index.json')) || []
const textbookFiles = readdirSync(DATA_DIR).filter((name) => name.endsWith('.json') && name !== 'index.json')
check(Array.isArray(index), 'index.json 不是数组')
check(index.length > 0, 'index.json 为空')
check(index.length === textbookFiles.length, '教材索引数量与词表文件数量不一致：' + index.length + ' vs ' + textbookFiles.length)

const seenIds = new Set()
const audioNames = new Set()
const imageFiles = new Set()
const coverFiles = new Set()
let totalWords = 0
let totalWithImage = 0

for (const meta of index) {
  check(typeof meta.id === 'string' && meta.id.length > 0, '教材缺少 id')
  check(!seenIds.has(meta.id), '教材 id 重复：' + meta.id)
  seenIds.add(meta.id)
  for (const key of ['version', 'publisher', 'grade', 'volume']) {
    check(typeof meta[key] === 'string' && meta[key].length > 0, meta.id + ' 缺少 ' + key)
  }
  check(typeof meta.wordCount === 'number' && meta.wordCount > 0, meta.id + ' wordCount 非法')
  check(typeof meta.unitCount === 'number' && meta.unitCount > 0, meta.id + ' unitCount 非法')

  // 封面以 meta.cover 声明为准：部分教材 id 不以文件前 8 位命名，不能再用 id.slice(0, 8) 猜文件名
  const declaredCover = meta.cover
    ? resolve(PUBLIC_DIR, String(meta.cover).replace(/^\//, ''))
    : join(COVER_DIR, meta.id.slice(0, 8).toLowerCase() + '.jpg')
  check(inside(PUBLIC_DIR, declaredCover) && existsSync(declaredCover), meta.id + ' 缺少封面图片：' + String(meta.cover || declaredCover))
  if (inside(PUBLIC_DIR, declaredCover) && existsSync(declaredCover)) coverFiles.add(declaredCover)

  const file = join(DATA_DIR, meta.id + '.json')
  if (!existsSync(file)) {
    failures.push(meta.id + ' 缺少词表文件')
    continue
  }
  const book = readJson(file)
  if (!book) continue
  check(book.id === meta.id, meta.id + ' 词表 id 不一致')
  check(Array.isArray(book.words), meta.id + ' 缺少 words')
  check(book.words.length === meta.wordCount, meta.id + ' 词条数与索引不一致')
  check(Array.isArray(book.units) && book.units.length === meta.unitCount, meta.id + ' 单元数不一致')
  check(Array.isArray(book.levels) && book.levels.length > 0, meta.id + ' 缺少关卡')
  totalWords += book.words.length

  const levelIds = new Set((book.levels || []).map((level) => level.id))
  const perLevel = new Map()
  const perUnit = new Map()
  const wordIds = new Set()
  for (const word of book.words) {
    check(typeof word.id === 'string' && word.id.length > 0, meta.id + ' 存在空 id')
    check(!wordIds.has(word.id), meta.id + ' 词条 id 重复：' + word.id)
    wordIds.add(word.id)
    check(typeof word.word === 'string' && word.word.length > 0, meta.id + '/' + word.id + ' 缺单词')
    check(typeof word.meaning === 'string', meta.id + '/' + word.id + ' 缺释义')
    check(typeof word.audio === 'string' && word.audio.length > 0, meta.id + '/' + word.id + ' 缺发音字段')
    check(typeof word.image === 'string', meta.id + '/' + word.id + ' image 必须是字符串，实际 ' + typeof word.image)
    check(word.unit >= 1 && word.unit <= meta.unitCount, meta.id + '/' + word.id + ' 单元号越界')
    check(levelIds.has(word.levelId), meta.id + '/' + word.id + ' 关卡号无对应关卡')
    if (typeof word.audio === 'string' && word.audio) {
      const audioFile = resolve(AUDIO_DIR, word.audio + '.mp3')
      check(inside(AUDIO_DIR, audioFile), meta.id + '/' + word.id + ' 发音路径越界：' + word.audio)
      if (inside(AUDIO_DIR, audioFile)) {
        audioNames.add(word.audio)
        check(existsSync(audioFile), meta.id + '/' + word.id + ' 发音文件缺失：' + word.audio)
        if (existsSync(audioFile)) {
          const size = statSync(audioFile).size
          check(size >= MIN_AUDIO_BYTES, meta.id + '/' + word.id + ' 发音文件过小（' + size + ' 字节）：' + word.audio)
        }
      }
    }
    if (typeof word.image === 'string' && word.image) {
      totalWithImage++
      const imageFile = resolve(PUBLIC_DIR, word.image.replace(/^\//, ''))
      check(inside(PUBLIC_DIR, imageFile), meta.id + '/' + word.id + ' 插画路径越界：' + word.image)
      if (inside(PUBLIC_DIR, imageFile)) {
        imageFiles.add(imageFile)
        check(existsSync(imageFile), meta.id + '/' + word.id + ' 插画文件缺失：' + word.image)
        if (existsSync(imageFile)) {
          const size = statSync(imageFile).size
          check(size >= MIN_IMAGE_BYTES, meta.id + '/' + word.id + ' 插画文件过小（' + size + ' 字节）：' + word.image)
        }
      }
    }
    perLevel.set(word.levelId, (perLevel.get(word.levelId) || 0) + 1)
    perUnit.set(word.unit, (perUnit.get(word.unit) || 0) + 1)
  }
  for (const level of book.levels || []) {
    check((perLevel.get(level.id) || 0) > 0, meta.id + ' 关卡 ' + level.id + ' 没有词条')
  }
  for (const unit of book.units || []) {
    check((perUnit.get(unit.unit) || 0) === unit.count, meta.id + ' 单元 ' + unit.unit + ' 词条数与声明不一致')
  }
}

// 默认册必须与静态词库逐条对齐（顺序、单元、关卡归属、关卡标题全同）。
const source = readFileSync(join(ROOT, 'src', 'data', 'words.ts'), 'utf8')
const legacyEntries = []
for (const match of source.matchAll(/\{[^{}]*\bid: '([^']+)'[^{}]*\}/g)) {
  const body = match[0]
  const num = (key) => {
    const hit = body.match(new RegExp('\\b' + key + ': (\\d+)'))
    return hit ? Number(hit[1]) : 0
  }
  legacyEntries.push({ id: match[1], unit: num('unit'), levelId: num('levelId') })
}
const legacyLevels = [...source.matchAll(/\{\s*id:\s*(\d+),\s*unit:\s*(\d+),\s*title:\s*'([^']*)',\s*subtitle:\s*'([^']*)'\s*\}/g)].map((match) => ({
  id: Number(match[1]), unit: Number(match[2]), title: match[3], subtitle: match[4],
}))
const defaultBook = readJson(join(DATA_DIR, DEFAULT_ID + '.json')) || { words: [], levels: [] }
check(defaultBook.words.length === legacyEntries.length, '默认册词条数与静态词库不一致：' + defaultBook.words.length + ' vs ' + legacyEntries.length)
defaultBook.words.forEach((word, index) => {
  const legacy = legacyEntries[index]
  if (!legacy) return
  check(word.id === legacy.id, '默认册第 ' + index + ' 条 id 不一致：' + word.id + ' vs ' + legacy.id)
  check(word.unit === legacy.unit, word.id + ' 单元号不一致')
  check(word.levelId === legacy.levelId, word.id + ' 关卡号不一致')
})
check(JSON.stringify(defaultBook.levels) === JSON.stringify(legacyLevels), '默认册关卡定义与静态词库不一致')

const audioFiles = [...audioNames].sort().map((name) => join(AUDIO_DIR, name + '.mp3')).filter((file) => existsSync(file) && statSync(file).size >= MIN_AUDIO_BYTES)
const allImages = [...new Set([...coverFiles, ...imageFiles])].sort().filter((file) => existsSync(file) && statSync(file).size >= MIN_IMAGE_BYTES)
for (const file of audioFiles) {
  const buf = readFileSync(file)
  if (buf.length >= MIN_AUDIO_BYTES) checkMp3Structure(file)
}
for (const file of allImages) checkImageMagic(file)

const audioSamples = sampleIndexes(audioFiles.length)
const imageSamples = sampleIndexes(allImages.length)
let decodedImages = 0
for (const index of imageSamples) {
  const file = allImages[index]
  try {
    const metadata = await sharp(file).metadata()
    check(metadata.width > 0 && metadata.height > 0, file + ' 图片尺寸非法')
    await sharp(file).raw().toBuffer()
    decodedImages++
  } catch (error) {
    failures.push(file + ' 图片解码失败：' + String(error && error.message || error).slice(0, 300))
  }
}
const ffprobe = ffprobeAvailable()
let decodedAudio = 0
if (ffprobe) {
  for (const index of audioSamples) {
    checkAudioDecode(audioFiles[index], ffprobe)
    decodedAudio++
  }
} else {
  const message = '未找到 ffprobe，音频实际解码抽检已跳过（MP3 帧结构仍全部校验）'
  if (REQUIRE_DECODE) failures.push(message)
  else warnings.push(message)
}

console.log('教材数：' + index.length)
console.log('词条总数：' + totalWords)
console.log('去重发音文件引用：' + audioNames.size)
console.log('带插画词条：' + totalWithImage)
console.log('图片魔数检查：' + allImages.length + '；实际像素解码：' + decodedImages + (DECODE_ALL ? '（全部）' : '（确定性抽样）'))
console.log('MP3 帧结构检查：' + audioFiles.length + '；ffprobe 解码抽检：' + decodedAudio)
console.log('默认册与静态词库逐条对齐：' + (defaultBook.words.length === legacyEntries.length))
for (const warning of warnings) console.warn('警告：' + warning)

if (failures.length > 0) {
  console.error('\n校验失败 ' + failures.length + ' 项：')
  for (const failure of failures.slice(0, 40)) console.error('  - ' + failure)
  if (failures.length > 40) console.error('  ... 其余 ' + (failures.length - 40) + ' 项省略')
  process.exit(1)
}
console.log('\n全部校验通过' + (warnings.length ? '（存在上述解码覆盖警告）' : ''))
