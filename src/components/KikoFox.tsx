import { useId, type CSSProperties } from 'react'

/** 小狐狸的反应状态，对应舞台上的动画与表情 */
export type FoxReaction = 'idle' | 'happy' | 'full' | 'deny'

/** 反应 → CSS 状态类（与 index.css 中的 .state-* 对应） */
const REACTION_STATE: Record<FoxReaction, string> = {
  idle: 'idle',
  happy: 'feeding',
  full: 'full',
  deny: 'broke',
}

/** 一个飘浮粒子（爱心 / 美食 / 金币 / 星星） */
export interface FoxParticle {
  id: number
  emoji: string
  /** 相对舞台中心的水平偏移（px） */
  offsetX: number
  /** 上浮过程中的额外水平漂移（px，写入 CSS 变量 --drift-x） */
  driftX: number
  /** 旋转角度（deg，写入 CSS 变量 --rot） */
  rot: number
  /** 动画延迟（s） */
  delay: number
}

interface KikoStageProps {
  reaction: FoxReaction
  /** 气泡中显示的台词；为空时显示默认问候 */
  message?: string
  /** 宠物名，用于空台词时的默认问候 */
  name?: string
  /** 是否正在朗读（显示音波） */
  speaking?: boolean
  /** 减弱动画（家长中心可关闭动效） */
  reduceMotion?: boolean
  /** 当前飘浮的粒子 */
  particles?: FoxParticle[]
}

/** 眼睛：不同反应切换不同表情 */
function FoxEyes({ reaction }: { reaction: FoxReaction }) {
  if (reaction === 'happy') {
    return (
      <g>
        <path d="M114 114 Q124 102 134 114" fill="none" stroke="#291509" strokeWidth={3.8} strokeLinecap="round" />
        <path d="M166 114 Q176 102 186 114" fill="none" stroke="#291509" strokeWidth={3.8} strokeLinecap="round" />
      </g>
    )
  }
  if (reaction === 'full') {
    return (
      <g>
        <path d="M115 113 Q124 105 133 113" fill="none" stroke="#291509" strokeWidth={3.5} strokeLinecap="round" />
        <path d="M167 113 Q176 105 185 113" fill="none" stroke="#291509" strokeWidth={3.5} strokeLinecap="round" />
      </g>
    )
  }
  if (reaction === 'deny') {
    return (
      <g>
        <circle cx={124} cy={113} r={9} fill="#291509" />
        <circle cx={122} cy={111} r={2.8} fill="#ffffff" />
        <path d="M114 104 Q124 108 133 102" fill="none" stroke="#9a3412" strokeWidth={2.5} strokeLinecap="round" />
        <circle cx={176} cy={113} r={9} fill="#291509" />
        <circle cx={174} cy={111} r={2.8} fill="#ffffff" />
        <path d="M167 102 Q176 108 186 104" fill="none" stroke="#9a3412" strokeWidth={2.5} strokeLinecap="round" />
      </g>
    )
  }
  return (
    <g>
      <circle cx={124} cy={112} r={9.5} fill="#291509" />
      <circle cx={121} cy={109} r={3.5} fill="#ffffff" />
      <circle cx={127} cy={114} r={1.6} fill="#ffffff" />
      <circle cx={176} cy={112} r={9.5} fill="#291509" />
      <circle cx={173} cy={109} r={3.5} fill="#ffffff" />
      <circle cx={179} cy={114} r={1.6} fill="#ffffff" />
    </g>
  )
}

/** 嘴巴：不同反应切换不同嘴型 */
function FoxMouth({ reaction }: { reaction: FoxReaction }) {
  if (reaction === 'happy') {
    return <path d="M141 132 Q150 148 159 132 Z" fill="#fb7185" stroke="#5c2812" strokeWidth={2} strokeLinejoin="round" />
  }
  if (reaction === 'full') {
    return <path d="M141 133 Q150 142 159 133" fill="none" stroke="#5c2812" strokeWidth={3} strokeLinecap="round" />
  }
  if (reaction === 'deny') {
    return <path d="M142 138 Q150 131 158 138" fill="none" stroke="#5c2812" strokeWidth={3} strokeLinecap="round" />
  }
  return <path d="M140 133 Q145 140 150 133 Q155 140 160 133" fill="none" stroke="#5c2812" strokeWidth={3} strokeLinecap="round" />
}

export default function KikoStage({
  reaction,
  message,
  name = '小狐狸',
  speaking = false,
  reduceMotion = false,
  particles = [],
}: KikoStageProps) {
  const stateClass = REACTION_STATE[reaction]
  const bubbleText = message?.trim() ? message : `嗨，我是${name}！`

  // 渐变 id 必须每个实例唯一：同一页面出现多个狐狸时，同名 id 会互相串色
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const furId = `foxFur-${uid}`
  const creamId = `cream-${uid}`
  const scarfId = `scarf-${uid}`

  return (
    <div className={`kiko-stage state-${stateClass}${reduceMotion ? ' kiko-reduced' : ''}`}>
      <div className="kiko-wood-planks" aria-hidden />

      {/* 台词气泡（key 变化时重新触发弹出动画） */}
      <div key={bubbleText} className="kiko-bubble" role="status" aria-live="polite">
        <span className="kiko-bubble-text">{bubbleText}</span>
        {speaking && (
          <span className="kiko-wave" aria-hidden>
            <span className="wave-bar" />
            <span className="wave-bar" />
            <span className="wave-bar" />
          </span>
        )}
        <span className="kiko-bubble-arrow" aria-hidden />
      </div>

      {/* 飘浮粒子层 */}
      <div className="kiko-particles" aria-hidden>
        {particles.map((p) => (
          <span
            key={p.id}
            className="particle-item"
            style={
              {
                left: `calc(50% + ${p.offsetX}px)`,
                top: '44%',
                animationDelay: `${p.delay}s`,
                '--drift-x': `${p.driftX}px`,
                '--rot': `${p.rot}deg`,
              } as CSSProperties
            }
          >
            {p.emoji}
          </span>
        ))}
      </div>

      {/* 地面阴影 */}
      <div className="kiko-shadow" aria-hidden />

      {/* Kiko 主体 */}
      <div className="kiko-wrapper">
        <svg viewBox="0 0 300 270" className="kiko-svg" role="img" aria-label={`${name} 动画形象`}>
          <defs>
            <linearGradient id={furId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#fb923c" />
              <stop offset="55%" stopColor="#f97316" />
              <stop offset="100%" stopColor="#ea580c" />
            </linearGradient>
            <linearGradient id={creamId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fffdf9" />
              <stop offset="100%" stopColor="#ffedd5" />
            </linearGradient>
            <linearGradient id={scarfId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="100%" stopColor="#0284c7" />
            </linearGradient>
          </defs>

          {/* 摇摆的大尾巴 */}
          <g className="kiko-tail">
            <path
              d="M202 186 C248 164, 276 196, 256 228 C240 250, 204 238, 194 212 Z"
              fill={`url(#${furId})`}
              stroke="#9a3412"
              strokeWidth={3.5}
              strokeLinejoin="round"
            />
            <path d="M236 178 C258 184, 268 206, 254 226 C243 236, 227 228, 224 210 C222 196, 228 184, 236 178 Z" fill={`url(#${creamId})`} />
          </g>

          {/* 身体与四肢组（待机时整体呼吸） */}
          <g className="kiko-body-group">
            {/* 腿 */}
            <ellipse cx={126} cy={234} rx={16} ry={12} fill="#ea580c" stroke="#9a3412" strokeWidth={3.5} />
            <ellipse cx={174} cy={234} rx={16} ry={12} fill="#ea580c" stroke="#9a3412" strokeWidth={3.5} />

            {/* 躯干（吃饱时膨胀） */}
            <g className="kiko-belly">
              <ellipse cx={150} cy={186} rx={44} ry={48} fill={`url(#${furId})`} stroke="#9a3412" strokeWidth={3.5} />
              <ellipse cx={150} cy={192} rx={26} ry={33} fill={`url(#${creamId})`} />
            </g>

            {/* 左手臂 */}
            <g className="arm-left">
              <path
                d="M112 162 C90 168, 84 188, 98 196 C108 201, 118 190, 120 176 Z"
                fill={`url(#${furId})`}
                stroke="#9a3412"
                strokeWidth={3.5}
                strokeLinejoin="round"
              />
              <circle cx={96} cy={192} r={7} fill="#fff7ed" />
            </g>

            {/* 右手臂 */}
            <g className="arm-right">
              <path
                d="M188 162 C210 168, 216 188, 202 196 C192 201, 182 190, 180 176 Z"
                fill={`url(#${furId})`}
                stroke="#9a3412"
                strokeWidth={3.5}
                strokeLinejoin="round"
              />
              <circle cx={204} cy={192} r={7} fill="#fff7ed" />
            </g>

            {/* 领巾 */}
            <g>
              <path
                d="M122 146 Q150 162 178 146 L172 160 Q150 170 128 160 Z"
                fill={`url(#${scarfId})`}
                stroke="#075985"
                strokeWidth={3}
                strokeLinejoin="round"
              />
              <path d="M158 158 L170 178 L156 175 L150 160 Z" fill={`url(#${scarfId})`} stroke="#075985" strokeWidth={3} strokeLinejoin="round" />
            </g>

            {/* 头部 */}
            <g>
              {/* 左耳 */}
              <g className="ear-left">
                <path d="M114 96 L96 42 L136 74 Z" fill={`url(#${furId})`} stroke="#9a3412" strokeWidth={3.5} strokeLinejoin="round" />
                <path d="M115 88 L103 55 L128 75 Z" fill="#fbcfe8" />
              </g>
              {/* 右耳 */}
              <g className="ear-right">
                <path d="M186 96 L204 42 L164 74 Z" fill={`url(#${furId})`} stroke="#9a3412" strokeWidth={3.5} strokeLinejoin="round" />
                <path d="M185 88 L197 55 L172 75 Z" fill="#fbcfe8" />
              </g>

              {/* 脸颊 */}
              <path
                d="M150 68 C192 68, 214 96, 212 124 C210 148, 184 158, 150 158 C116 158, 90 148, 88 124 C86 96, 108 68, 150 68 Z"
                fill={`url(#${furId})`}
                stroke="#9a3412"
                strokeWidth={3.5}
              />
              <path d="M90 124 C106 120, 126 124, 150 116 C174 124, 194 120, 210 124 C206 146, 182 158, 150 158 C118 158, 94 146, 90 124 Z" fill={`url(#${creamId})`} />

              {/* 腮红 */}
              <ellipse cx={107} cy={126} rx={9} ry={5.5} fill="#fda4af" opacity={0.65} />
              <ellipse cx={193} cy={126} rx={9} ry={5.5} fill="#fda4af" opacity={0.65} />

              {/* 眼睛（按反应切换） */}
              <FoxEyes reaction={reaction} />

              {/* 鼻头 */}
              <ellipse cx={150} cy={125} rx={6.5} ry={4.5} fill="#3b1d0e" />

              {/* 嘴巴（按反应切换） */}
              <FoxMouth reaction={reaction} />

              {/* 金币不足时的委屈汗滴 */}
              {reaction === 'deny' && (
                <g>
                  <path
                    d="M204 86 C204 86, 197 97, 197 102 C197 106, 200.2 109, 204 109 C207.8 109, 211 106, 211 102 C211 97, 204 86, 204 86 Z"
                    fill="#60a5fa"
                    stroke="#1d4ed8"
                    strokeWidth={1.8}
                  />
                </g>
              )}
            </g>
          </g>
        </svg>
      </div>
    </div>
  )
}
