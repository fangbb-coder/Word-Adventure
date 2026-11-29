let cachedVoices: SpeechSynthesisVoice[] = []

/** 预生成音频目录（内置词条按 id 命名），移动端最稳定的发音来源 */
const AUDIO_BASE = '/assets/audio'
const AUDIO_TIMEOUT_MS = 6000

let currentAudio: HTMLAudioElement | null = null
let stopAudio: (() => void) | null = null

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
    const audio = new Audio()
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
    audio.src = url
    const started = audio.play()
    if (started) started.catch(() => finish(false))
  })
}

/**
 * 播放单词发音：优先播放预生成音频（微信 / 手机浏览器稳定），
 * 自定义词表或音频不可用时回退 Web Speech API。
 * @param wordId 内置词条 id；以 cw- 开头的自定义词没有音频
 */
export async function speakWord(text: string, wordId?: string, rate = 0.85): Promise<boolean> {
  stopSpeaking()
  if (!text.trim()) return false
  if (wordId && !wordId.startsWith('cw-')) {
    const played = await playAudio(`${AUDIO_BASE}/${encodeURIComponent(wordId)}.mp3`)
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

export function stopSpeaking(): void {
  stopAudio?.()
  if (isSpeechSupported()) window.speechSynthesis.cancel()
}
