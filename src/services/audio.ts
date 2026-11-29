/** 使用 Web Audio 合成轻量音效，避免引入外部音频资源 */
let context: AudioContext | null = null

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!context) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    context = new Ctor()
  }
  if (context.state === 'suspended') void context.resume()
  return context
}

function tone(frequency: number, startAt: number, duration: number, type: OscillatorType, gainValue = 0.06): void {
  const ctx = getContext()
  if (!ctx) return
  const oscillator = ctx.createOscillator()
  const gain = ctx.createGain()
  oscillator.type = type
  oscillator.frequency.setValueAtTime(frequency, ctx.currentTime + startAt)
  gain.gain.setValueAtTime(0.0001, ctx.currentTime + startAt)
  gain.gain.exponentialRampToValueAtTime(gainValue, ctx.currentTime + startAt + 0.02)
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + startAt + duration)
  oscillator.connect(gain)
  gain.connect(ctx.destination)
  oscillator.start(ctx.currentTime + startAt)
  oscillator.stop(ctx.currentTime + startAt + duration + 0.02)
}

export const sfx = {
  tap(): void {
    tone(660, 0, 0.08, 'sine', 0.035)
  },
  correct(): void {
    tone(660, 0, 0.12, 'sine')
    tone(880, 0.1, 0.16, 'sine')
    tone(1046, 0.2, 0.2, 'sine')
  },
  wrong(): void {
    tone(300, 0, 0.12, 'triangle', 0.05)
    tone(220, 0.1, 0.16, 'triangle', 0.05)
  },
  complete(): void {
    tone(523, 0, 0.14, 'sine')
    tone(659, 0.12, 0.14, 'sine')
    tone(784, 0.24, 0.18, 'sine')
    tone(1046, 0.38, 0.3, 'sine')
  },
  feed(): void {
    // 开心上扬三连音，像小狐狸"啾啾"叫
    tone(520, 0, 0.09, 'sine', 0.05)
    tone(660, 0.1, 0.09, 'sine', 0.05)
    tone(880, 0.2, 0.16, 'sine', 0.05)
  },
}
