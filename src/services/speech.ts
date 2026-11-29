let cachedVoices: SpeechSynthesisVoice[] = []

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

/** 优先英式发音，其次任意英语语音 */
function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = loadVoices()
  return (
    voices.find((voice) => voice.lang === 'en-GB') ??
    voices.find((voice) => voice.lang.toLowerCase().startsWith('en')) ??
    voices[0]
  )
}

/** 播放英文发音；不支持或失败时静默返回 false，由 UI 给出提示 */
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
  if (isSpeechSupported()) window.speechSynthesis.cancel()
}
