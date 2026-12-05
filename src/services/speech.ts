let cachedVoices: SpeechSynthesisVoice[] = []

/** 预生成音频目录（内置词条按 id 命名），移动端最稳定的发音来源 */
const AUDIO_BASE = '/assets/audio'
const AUDIO_TIMEOUT_MS = 6000

let currentAudio: HTMLAudioElement | null = null
let stopAudio: (() => void) | null = null

/** 已加载的音频对象缓存：复用可避免重复下载与解码延迟 */
const audioCache = new Map<string, HTMLAudioElement>()
const MAX_CACHED_AUDIO = 40
let audioUnlocked = false

/**
 * 音频重新生成后的版本号：/assets/* 被 CDN/浏览器按 immutable 长缓存，
 * 同名替换文件客户端不会重新下载，因此换音频必须同时让 URL 变化。
 */
const AUDIO_VERSION: Record<string, string> = { their: '3' }

/**
 * 发音文件名：优先用词条自带的 audio 字段（动态教材按词头命名），
 * 缺省回退到词条 id（内置词库按 id 命名）。
 */
function audioNameFor(wordId: string, audio?: string): string {
  return audio || wordId
}

function audioUrlFor(wordId: string, audio?: string): string {
  const name = audioNameFor(wordId, audio)
  const version = AUDIO_VERSION[name]
  const suffix = version ? `?v=${version}` : ''
  return `${AUDIO_BASE}/${encodeURIComponent(name)}.mp3${suffix}`
}

function getAudio(url: string): HTMLAudioElement {
  const cached = audioCache.get(url)
  if (cached) {
    try {
      cached.currentTime = 0
    } catch {
      // 元数据尚未加载时忽略
    }
    return cached
  }
  const audio = new Audio()
  audio.preload = 'auto'
  audio.src = url
  audioCache.set(url, audio)
  if (audioCache.size > MAX_CACHED_AUDIO) {
    const oldest = audioCache.keys().next().value
    if (oldest && oldest !== url) audioCache.delete(oldest)
  }
  return audio
}

/**
 * 预热本关单词音频：进入关卡时调用，把 mp3 提前下载并解码，
 * 播放时不再等待网络，避免手机弱网下发音延迟。
 */
export function preloadWords(
  wordIds: readonly string[],
  audioNames?: ReadonlyMap<string, string>,
): void {
  if (typeof window === 'undefined' || typeof window.Audio !== 'function') return
  for (const id of wordIds) {
    if (!id || id.startsWith('cw-')) continue
    const url = audioUrlFor(id, audioNames?.get(id))
    if (audioCache.has(url)) continue
    const audio = getAudio(url)
    try {
      audio.load()
    } catch {
      // 预加载失败不影响后续播放时重试
    }
  }
}

/**
 * 在用户首次点击时解锁音频播放。
 * 移动端浏览器禁止无用户操作时自动播放，提前在手势内播放一段静音，
 * 后续学习页自动播报首词才不会被拦截。
 */
export function unlockAudio(): void {
  if (audioUnlocked || typeof window === 'undefined') return
  audioUnlocked = true
  try {
    const silence = new Audio(
      'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=',
    )
    silence.volume = 0
    void silence.play().catch(() => undefined)
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (Ctx) {
      const context = new Ctx()
      void context.resume()
      window.setTimeout(() => void context.close().catch(() => undefined), 800)
    }
  } catch {
    // 解锁失败时保持静默，用户仍可手动点击发音
  }
}

function loadVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !window.speechSynthesis) return []
  const voices = window.speechSynthesis.getVoices()
  if (voices.length > 0) cachedVoices = voices
  return cachedVoices
}

if (typeof window !== 'undefined' && window.speechSynthesis) {
  loadVoices()
  window.speechSynthesis.addEventListener('voiceschanged', loadVoices)
}

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && Boolean(window.speechSynthesis)
}

/** 只选英语语音：避免设备只装中文语音时用中文腔读英文 */
function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = loadVoices()
  return (
    voices.find((voice) => voice.lang === 'en-GB') ??
    voices.find((voice) => voice.lang.toLowerCase().startsWith('en-')) ??
    voices.find((voice) => voice.lang.toLowerCase() === 'en')
  )
}

/** 播放已生成的 mp3；加载失败或超时返回 false 以便回退 */
function playAudio(url: string): Promise<boolean> {
  if (typeof window === 'undefined' || typeof window.Audio !== 'function') {
    return Promise.resolve(false)
  }
  return new Promise<boolean>((resolve) => {
    const audio = getAudio(url)
    currentAudio = audio
    let settled = false
    let timer = 0

    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      audio.onended = null
      audio.onerror = null
      if (!ok) audio.pause()
      if (currentAudio === audio) {
        currentAudio = null
        stopAudio = null
      }
      resolve(ok)
    }

    // 切题 / 重复点击时主动停止：视为播放结束，避免误报失败
    stopAudio = () => finish(true)
    audio.onended = () => finish(true)
    audio.onerror = () => finish(false)
    // 移动端首次加载可能较慢，超时后回退到系统语音
    timer = window.setTimeout(() => finish(false), AUDIO_TIMEOUT_MS)
    const started = audio.play()
    if (started) started.catch(() => finish(false))
  })
}

/**
 * 播放单词发音：优先播放预生成音频（微信 / 手机浏览器稳定），
 * 自定义词表或音频不可用时回退 Web Speech API。
 * @param wordId 内置词条 id；以 cw- 开头的自定义词没有音频
 */
export async function speakWord(
  text: string,
  wordId?: string,
  rate = 0.85,
  audio?: string,
): Promise<boolean> {
  stopSpeaking()
  if (!text.trim()) return false
  if (wordId && !wordId.startsWith('cw-')) {
    const played = await playAudio(audioUrlFor(wordId, audio))
    if (played) return true
  }
  return speakEnglish(text, rate)
}

/** Web Speech 兜底：不支持、没有英语语音或播放失败时返回 false */
export function speakEnglish(text: string, rate = 0.85): Promise<boolean> {
  return new Promise((resolve) => {
    if (!isSpeechSupported() || !text.trim()) {
      resolve(false)
      return
    }
    const synth = window.speechSynthesis
    synth.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'en-GB'
    utterance.rate = rate
    utterance.pitch = 1.05
    const voice = pickVoice()
    if (voice) utterance.voice = voice
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      resolve(ok)
    }
    utterance.onend = () => finish(true)
    utterance.onerror = () => finish(false)
    // 部分浏览器不触发 onend，兜底超时避免按钮一直处于播放态
    window.setTimeout(() => finish(true), Math.max(2500, text.length * 220))
    synth.speak(utterance)
  })
}

/** 中文语音（宠物台词等）：不可用或播放失败时返回 false，调用方静默降级 */
export function speakChinese(text: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!isSpeechSupported() || !text.trim()) {
      resolve(false)
      return
    }
    const synth = window.speechSynthesis
    synth.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'zh-CN'
    utterance.rate = 1.05
    utterance.pitch = 1.25
    const voices = loadVoices()
    const voice =
      voices.find((item) => item.lang === 'zh-CN') ??
      voices.find((item) => item.lang.toLowerCase().startsWith('zh'))
    if (voice) utterance.voice = voice
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      resolve(ok)
    }
    utterance.onend = () => finish(true)
    utterance.onerror = () => finish(false)
    window.setTimeout(() => finish(true), Math.max(3000, text.length * 260))
    synth.speak(utterance)
  })
}

export function stopSpeaking(): void {
  stopAudio?.()
  if (isSpeechSupported()) window.speechSynthesis.cancel()
}

/** 小狐狸台词预生成音频目录（女童声 zh-CN-XiaoyiNeural，统一音色） */
const PET_AUDIO_BASE = '/assets/audio/pet'

function petAudioUrl(id: string): string {
  return `${PET_AUDIO_BASE}/${encodeURIComponent(id)}.mp3`
}

/** 进入宠物页时预加载所有台词，避免首次播放卡顿 */
export function preloadPetAudio(ids: readonly string[]): void {
  if (typeof window === 'undefined' || typeof window.Audio !== 'function') return
  for (const id of ids) {
    if (!id) continue
    const url = petAudioUrl(id)
    if (audioCache.has(url)) continue
    const audio = getAudio(url)
    try {
      audio.load()
    } catch {
      // 预加载失败不影响后续播放时重试
    }
  }
}

/**
 * 播放小狐狸台词：优先播放预生成的女童声 mp3（音色统一、移动端稳定），
 * 加载失败时回退 Web Speech 中文朗读，保证不会完全无声。
 */
export async function playPetAudio(id: string, fallbackText?: string): Promise<boolean> {
  stopSpeaking()
  if (!id) return false
  const played = await playAudio(petAudioUrl(id))
  if (played) return true
  if (fallbackText) return speakChinese(fallbackText)
  return false
}
