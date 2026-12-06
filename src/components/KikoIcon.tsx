import { useId } from 'react'

interface KikoIconProps {
  /** 控制图标尺寸的类名（如 h-14 w-14） */
  className?: string
  /** 是否播放待机呼吸 / 摇尾动画（首页卡片开，小入口关） */
  animate?: boolean
  /** 无障碍标题 */
  title?: string
}

/**
 * 紧凑版小狐狸头像，用于首页卡片 / 入口按钮等小尺寸位置。
 * 与宠物页 KikoStage 共用同一套造型，保持视觉一致。
 */
export default function KikoIcon({ className, animate = true, title = '小狐狸' }: KikoIconProps) {
  // 渐变 id 必须每个实例唯一：同一页面出现多个狐狸时，同名 id 会互相串色
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const furId = `foxFur-${uid}`
  const creamId = `cream-${uid}`
  const scarfId = `scarf-${uid}`
  return (
    <svg
      viewBox="0 0 300 270"
      className={`kiko-icon ${animate ? '' : 'kiko-static'} ${className ?? ''}`}
      role="img"
      aria-label={title}
    >
      <title>{title}</title>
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

      {/* 尾巴（待机时轻摇） */}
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

      {/* 身体组（待机时整体呼吸） */}
      <g className="kiko-body-group">
        {/* 腿 */}
        <ellipse cx={126} cy={234} rx={16} ry={12} fill="#ea580c" stroke="#9a3412" strokeWidth={3.5} />
        <ellipse cx={174} cy={234} rx={16} ry={12} fill="#ea580c" stroke="#9a3412" strokeWidth={3.5} />

        {/* 躯干 */}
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
          <g className="ear-left">
            <path d="M114 96 L96 42 L136 74 Z" fill={`url(#${furId})`} stroke="#9a3412" strokeWidth={3.5} strokeLinejoin="round" />
            <path d="M115 88 L103 55 L128 75 Z" fill="#fbcfe8" />
          </g>
          <g className="ear-right">
            <path d="M186 96 L204 42 L164 74 Z" fill={`url(#${furId})`} stroke="#9a3412" strokeWidth={3.5} strokeLinejoin="round" />
            <path d="M185 88 L197 55 L172 75 Z" fill="#fbcfe8" />
          </g>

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

          {/* 待机眼睛 */}
          <circle cx={124} cy={112} r={9.5} fill="#291509" />
          <circle cx={121} cy={109} r={3.5} fill="#ffffff" />
          <circle cx={127} cy={114} r={1.6} fill="#ffffff" />
          <circle cx={176} cy={112} r={9.5} fill="#291509" />
          <circle cx={173} cy={109} r={3.5} fill="#ffffff" />
          <circle cx={179} cy={114} r={1.6} fill="#ffffff" />

          {/* 鼻头 */}
          <ellipse cx={150} cy={125} rx={6.5} ry={4.5} fill="#3b1d0e" />

          {/* 待机嘴巴 */}
          <path d="M140 133 Q145 140 150 133 Q155 140 160 133" fill="none" stroke="#5c2812" strokeWidth={3} strokeLinecap="round" />
        </g>
      </g>
    </svg>
  )
}
