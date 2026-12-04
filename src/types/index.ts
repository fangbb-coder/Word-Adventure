/** 题型：看图拼写 / 听音拼写 / 字母拼图 */
export type QuestionType = 'picture' | 'listen' | 'puzzle'

/** 内置词库中的一条单词 */
export interface WordEntry {
  id: string
  word: string
  /** 可接受的其它拼写（如英式/美式变体） */
  acceptedAnswers?: string[]
  meaning: string
  phonetic: string
  /** 对应教材单元 1-6 */
  unit: number
  /** 所属关卡 1-14 */
  levelId: number
  category: string
  emoji: string
  /** 有 AI 插画时使用，缺省回退 emoji */
  image?: string
  difficulty: number
}

/** 关卡定义 */
export interface LevelDef {
  id: number
  unit: number
  title: string
  subtitle: string
}

/** 每个单词的学习进度 */
export interface WordProgress {
  wordId: string
  correctCount: number
  incorrectCount: number
  lastPracticedAt: string
  /** 到期复习时间（ISO 字符串），空表示未学 */
  nextReviewAt: string
  consecutiveCorrect: number
  /** 0 未掌握 → 4 长期稳定 */
  masteryLevel: number
}

/** 单次练习的金币明细 */
export interface RewardBreakdown {
  /** 完成一关的基础金币 */
  base: number
  /** 全对额外金币 */
  perfect: number
  /** 连续打卡奖励 */
  streakBonus: number
  /** 当日首次练习双倍 */
  doubled: boolean
  /** 重练同一关减半 */
  halved: boolean
  /** 是否触达当日金币上限 */
  capped: boolean
}

/** 单关成绩 */
export interface LevelResult {
  levelId: number
  stars: number
  correct: number
  total: number
  /** 本次获得的金币（沿用 coins 字段，语义为金币） */
  coins: number
  xp: number
  /** 结算幂等 ID */
  sessionId: string
  breakdown?: RewardBreakdown
}

/** 关卡通关记录 */
export interface LevelClearRecord {
  stars: number
  bestAccuracy: number
  clearedAt: string
}

export interface PetState {
  name: string
  level: number
  xp: number
  /** 0-100，喂食恢复 */
  fullness: number
  lastFedAt: string
}

export interface DailyTask {
  date: string
  clearedLevels: number
  claimed: boolean
  /** 当日已获得的金币，用于每日上限判断 */
  earnedPoints: number
}

export interface CustomWord {
  id: string
  word: string
  meaning: string
  phonetic?: string
  unit?: number
}

export interface CustomBook {
  id: string
  name: string
  words: CustomWord[]
  createdAt: string
}

export interface Settings {
  /** 家长中心 PIN，默认 1234 */
  pin: string
  sound: boolean
  reduceMotion: boolean
  /** 起始单元 1-6：学习顺序从此单元开始，到 6 后轮回到 1 */
  startUnit: number
  /** 进入听音题、答对后是否自动播报单词发音 */
  autoSpeak: boolean
  /** 是否已完成首次登录引导（选起始单元）；旧数据无此字段，缺失视为 false */
  onboarded?: boolean
}

/** 本地持久化的全部游戏数据 */
export interface GameData {
  schemaVersion: number
  /** 最后一次修改时间，用于多设备同步时判断新旧 */
  updatedAt: string
  nickname: string
  level: number
  xp: number
  /** 金币余额（沿用 coins 字段，界面统一称「金币」） */
  coins: number
  /** 已购买未喂食的食物库存：{ foodId: 数量 } */
  inventory: Record<string, number>
  /** 累计喂养次数，宠物等级据此提升 */
  totalFeeds: number
  streak: number
  lastStudyDate: string
  pet: PetState
  levelClears: Record<string, LevelClearRecord>
  wordProgress: Record<string, WordProgress>
  wrongBook: string[]
  dailyTask: DailyTask
  /** 已发放奖励的结算 ID，保证幂等 */
  claimedSessions: string[]
  customBooks: CustomBook[]
  settings: Settings
  /** 最近一次学习结果，供结算页展示 */
  lastResult: LevelResult | null
}

/** 单题作答记录 */
export interface AnswerRecord {
  wordId: string
  questionType: QuestionType
  correct: boolean
  attempts: number
  usedHint: boolean
}

/** 账号角色：admin 可进入用户管理页创建账号 */
export type Role = 'admin' | 'user'

/** 当前登录用户（不含任何凭据） */
export interface SessionUser {
  username: string
  role: Role
}
