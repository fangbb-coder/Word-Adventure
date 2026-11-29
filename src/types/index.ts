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

/** 单关成绩 */
export interface LevelResult {
  levelId: number
  stars: number
  correct: number
  total: number
  coins: number
  xp: number
  /** 结算幂等 ID */
  sessionId: string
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
}

/** 本地持久化的全部游戏数据 */
export interface GameData {
  schemaVersion: number
  /** 最后一次修改时间，用于多设备同步时判断新旧 */
  updatedAt: string
  nickname: string
  level: number
  xp: number
  coins: number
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
