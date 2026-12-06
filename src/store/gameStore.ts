import { create } from 'zustand'
import type { CustomBook, CustomWord, GameData, LevelResult, Settings } from '../types'
import { getFood } from '../data/foods'
import { nextAfterCorrect, nextAfterIncorrect } from '../services/learning'
import {
  computeLevelReward,
  levelFromXp,
  petLevelFromFeeds,
  getDecayedFullness,
  FULLNESS_MAX,
} from '../services/reward'
import { mergeGameData } from '../services/merge'
import { createDefaultData, loadData, normalizeData, saveData, todayString } from '../services/storage'
import {
  fetchRemote,
  pushRemote,
  schedulePush,
  cancelPush,
  resetSyncRevision,
  syncStatusFromPush,
  type SyncStatus,
} from '../services/sync'

interface GameActions {
  /** 记录单题结果：更新掌握度、错词本，并持久化 */
  recordAnswer: (wordId: string, correct: boolean) => void
  /** 关卡结束结算一次；传入 sessionId 时保证同一场练习只发一次奖 */
  completeLevel: (
    levelId: number,
    correct: number,
    total: number,
    markCleared?: boolean,
    sessionId?: string,
  ) => LevelResult
  /** 用金币购买食物，存入库存 */
  buyFood: (foodId: string) => 'ok' | 'no-points' | 'unknown'
  /** 用库存里的食物喂养：恢复对应饱食度、累计喂养次数 */
  feedPet: (foodId: string) => 'ok' | 'no-food' | 'full'
  addCustomBook: (name: string, words: CustomWord[]) => void
  updateCustomBook: (id: string, name: string, words: CustomWord[]) => void
  removeCustomBook: (id: string) => void
  updateSettings: (patch: Partial<Settings>) => void
  /** 清空与教材绑定的学习进度（词条进度、通关记录、错词本）：换教材时调用 */
  resetProgress: () => void
  renamePlayer: (name: string) => void
  /** 从服务器拉取最新数据；本地更新时改为上传 */
  pullFromServer: () => Promise<void>
  /** 登录后切换到该用户：把本地缓存的数据装入内存（storage 层需先 setStorageUser） */
  activateUser: () => void
  /** 退出登录：清空内存中的学习数据，避免下一个账号看到上一个账号的内容 */
  deactivateUser: () => void
  reset: () => void
}

export type GameStore = GameData & GameActions & {
  syncStatus: SyncStatus
  /** 首次从服务器拉取是否已完成：家长中心据此判断服务端密码状态，避免用本地旧值误判 */
  hydrated: boolean
}

function snapshot(state: GameStore): GameData {
  const {
    schemaVersion,
    nickname,
    level,
    xp,
    coins,
    inventory,
    totalFeeds,
    streak,
    lastStudyDate,
    pet,
    levelClears,
    wordProgress,
    wrongBook,
    dailyTask,
    claimedSessions,
    customBooks,
    settings,
    lastResult,
    updatedAt,
  } = state
  return {
    schemaVersion,
    nickname,
    level,
    xp,
    coins,
    inventory,
    totalFeeds,
    streak,
    lastStudyDate,
    pet,
    levelClears,
    wordProgress,
    wrongBook,
    dailyTask,
    claimedSessions,
    customBooks,
    settings,
    lastResult,
    updatedAt,
  }
}

function persist(next: GameStore): void {
  const data = { ...snapshot(next), updatedAt: new Date().toISOString() }
  saveData(data)
  schedulePush(
    data,
    (status) => useGame.setState({ syncStatus: status }),
    // 乐观锁冲突：服务器已有更新版本，重新拉取按 updatedAt 合并，避免旧数据覆盖新数据
    () => void useGame.getState().pullFromServer(),
  )
}

function yesterdayOf(today: string): string {
  const date = new Date(`${today}T00:00:00`)
  date.setDate(date.getDate() - 1)
  return todayString(date)
}

const initialData = loadData()

export const useGame = create<GameStore>()((set, get) => ({
  ...initialData,
  syncStatus: 'idle',
  hydrated: false,

  recordAnswer: (wordId, correct) => {
    const state = get()
    const progress = { ...state.wordProgress }
    const updated = correct
      ? nextAfterCorrect(wordId, progress[wordId])
      : nextAfterIncorrect(wordId, progress[wordId])
    progress[wordId] = updated

    let wrongBook = state.wrongBook
    if (!correct) {
      wrongBook = state.wrongBook.includes(wordId) ? state.wrongBook : [...state.wrongBook, wordId]
    } else if (updated.masteryLevel >= 2) {
      wrongBook = state.wrongBook.filter((id) => id !== wordId)
    }

    const next = { ...state, wordProgress: progress, wrongBook }
    set(next)
    persist(next)
  },

  completeLevel: (levelId, correct, total, markCleared = true, sessionId) => {
    const state = get()

    // 结算幂等：同一场练习重复触发时不再重复发奖（claimedSessions 只写不读会导致双倍金币）
    const sessionKey = sessionId ?? `L${levelId}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
    if (state.claimedSessions.includes(sessionKey)) {
      const prior = state.lastResult
      if (prior && prior.sessionId === sessionKey) return prior
      return {
        levelId,
        stars: prior?.stars ?? 1,
        correct,
        total,
        coins: 0,
        xp: 0,
        sessionId: sessionKey,
      }
    }

    const today = todayString()
    const isNewDay = state.dailyTask.date !== today
    // 当日已得金币（跨天清零）
    const todayEarned = isNewDay ? 0 : Math.max(0, state.dailyTask.earnedPoints ?? 0)
    const clearedToday = isNewDay ? 0 : state.dailyTask.clearedLevels
    // 当日首次完成练习：双倍金币。用「当日已得金币」判断，
    // 避免未通关的练习因 clearedLevels 不增长而反复触发双倍。
    const firstToday = todayEarned === 0
    // 该关此前已通关：重练只给半分
    const levelAlreadyCleared = Boolean(state.levelClears[String(levelId)])

    let streak = state.streak
    if (state.lastStudyDate === today) {
      streak = Math.max(1, streak)
    } else if (state.lastStudyDate === yesterdayOf(today)) {
      streak += 1
    } else {
      streak = 1
    }

    const reward = computeLevelReward(correct, total, {
      todayEarned,
      streak,
      levelAlreadyCleared,
      firstToday,
    })

    // 金币只进玩家账户，宠物等级由累计喂养次数决定
    const totalXp = state.xp + reward.xp

    const previousClear = state.levelClears[String(levelId)]
    const accuracy = total > 0 ? correct / total : 0
    const levelClears = markCleared
      ? {
          ...state.levelClears,
          [String(levelId)]: {
            stars: Math.max(previousClear?.stars ?? 0, reward.stars),
            bestAccuracy: Math.max(previousClear?.bestAccuracy ?? 0, accuracy),
            clearedAt: today,
          },
        }
      : state.levelClears

    const result: LevelResult = {
      levelId,
      stars: reward.stars,
      correct,
      total,
      coins: reward.coins,
      xp: reward.xp,
      sessionId: sessionKey,
      breakdown: reward.breakdown,
    }

    const next: GameStore = {
      ...state,
      xp: totalXp,
      level: levelFromXp(totalXp),
      coins: state.coins + reward.coins,
      streak,
      lastStudyDate: today,
      levelClears,
      dailyTask: {
        date: today,
        clearedLevels: markCleared ? clearedToday + 1 : clearedToday,
        claimed: state.dailyTask.claimed,
        earnedPoints: todayEarned + reward.coins,
      },
      claimedSessions: [...state.claimedSessions, sessionKey].slice(-200),
      lastResult: result,
    }
    set(next)
    persist(next)
    return result
  },

  buyFood: (foodId) => {
    const state = get()
    const food = getFood(foodId)
    if (!food) return 'unknown'
    if (state.coins < food.price) return 'no-points'
    const next: GameStore = {
      ...state,
      coins: state.coins - food.price,
      inventory: { ...state.inventory, [foodId]: (state.inventory[foodId] ?? 0) + 1 },
    }
    set(next)
    persist(next)
    return 'ok'
  },

  feedPet: (foodId) => {
    const state = get()
    const food = getFood(foodId)
    if (!food) return 'no-food'
    const owned = state.inventory[foodId] ?? 0
    if (owned <= 0) return 'no-food'

    const now = Date.now()
    // 用衰减后的真实饱食度判断：旧数据卡在 100 也会随天数下降，自动解锁喂食
    const currentFullness = getDecayedFullness(state.pet, now)
    if (currentFullness >= FULLNESS_MAX) return 'full'

    const inventory = { ...state.inventory, [foodId]: owned - 1 }
    if (inventory[foodId] <= 0) delete inventory[foodId]

    const totalFeeds = state.totalFeeds + 1
    const next: GameStore = {
      ...state,
      inventory,
      totalFeeds,
      pet: {
        ...state.pet,
        fullness: Math.min(FULLNESS_MAX, currentFullness + food.fullness),
        level: petLevelFromFeeds(totalFeeds),
        lastFedAt: new Date(now).toISOString(),
      },
    }
    set(next)
    persist(next)
    return 'ok'
  },

  addCustomBook: (name, words) => {
    const state = get()
    const book: CustomBook = {
      id: `book-${Date.now()}`,
      name: name.trim() || '我的词表',
      words,
      createdAt: new Date().toISOString(),
    }
    const next = { ...state, customBooks: [...state.customBooks, book] }
    set(next)
    persist(next)
  },

  updateCustomBook: (id, name, words) => {
    const state = get()
    const next = {
      ...state,
      customBooks: state.customBooks.map((book) =>
        book.id === id ? { ...book, name: name.trim() || book.name, words } : book,
      ),
    }
    set(next)
    persist(next)
  },

  removeCustomBook: (id) => {
    const state = get()
    const next = { ...state, customBooks: state.customBooks.filter((book) => book.id !== id) }
    set(next)
    persist(next)
  },

  updateSettings: (patch) => {
    const state = get()
    const next = { ...state, settings: { ...state.settings, ...patch } }
    set(next)
    persist(next)
  },

  resetProgress: () => {
    const state = get()
    const next = {
      ...state,
      levelClears: {},
      wordProgress: {},
      wrongBook: [],
      claimedSessions: [],
      lastResult: null,
    }
    set(next)
    persist(next)
  },

  renamePlayer: (name) => {
    const state = get()
    const next = { ...state, nickname: name.trim() || '小冒险家' }
    set(next)
    persist(next)
  },

  pullFromServer: async () => {
    const result = await fetchRemote()
    const localData = loadData()

    if (result.status === 'unauthorized') {
      // 登录已失效：既不上传也不覆盖服务器，等重新登录后再同步
      set({ syncStatus: 'unauthorized', hydrated: true })
      return
    }
    if (result.status === 'offline' || result.status === 'invalid') {
      // 离线或服务端返回无法理解的响应：绝不用本地旧数据覆盖服务器
      set({ syncStatus: 'offline', hydrated: true })
      return
    }
    if (result.status === 'empty') {
      // 服务器明确没有数据：这是唯一允许把本地数据推上去的场景
      if (!localData.updatedAt) {
        // 服务器与本地都还没有数据，保持待同步状态，避免首次打开就显示离线
        set({ syncStatus: 'idle', hydrated: true })
        return
      }
      const pushed = await pushRemote(localData)
      set({ syncStatus: syncStatusFromPush(pushed), hydrated: true })
      return
    }

    const remoteData = normalizeData(result.data as GameData)
    if ((remoteData.updatedAt ?? '') >= (localData.updatedAt ?? '')) {
      // 服务器更新：丢弃本地尚未发出的旧数据，避免回写覆盖
      cancelPush()
      set({ ...remoteData, syncStatus: 'synced', hydrated: true })
      saveData(remoteData)
      return
    }
    // 本地更新：推送到服务器；乐观锁冲突说明服务器在读取后又被改写，
    // 重新拉取后按条目合并（而不是整份覆盖），再把合并结果推回去
    let pushed = await pushRemote(localData)
    if (pushed === 'conflict') {
      const retry = await fetchRemote()
      if (retry.status === 'ok') {
        const merged = mergeGameData(normalizeData(retry.data as GameData), localData)
        cancelPush()
        set({ ...merged, syncStatus: 'syncing', hydrated: true })
        saveData(merged)
        pushed = await pushRemote(merged)
      }
    }
    set({ syncStatus: syncStatusFromPush(pushed), hydrated: true })
  },

  activateUser: () => {
    cancelPush()
    // 换账号：乐观锁基线属于上一个账号，必须归零，
    // 否则新账号会带着别人的 revision 去写入，服务端持续 409，数据永远同步不上去
    resetSyncRevision()
    const data = loadData()
    set({ ...data, syncStatus: 'idle', hydrated: false })
  },

  deactivateUser: () => {
    cancelPush()
    resetSyncRevision()
    set({ ...createDefaultData(), syncStatus: 'idle', hydrated: false })
  },

  reset: () => {
    const fresh = { ...createDefaultData(), updatedAt: new Date().toISOString() }
    cancelPush()
    set({ ...fresh, syncStatus: 'syncing' } as GameStore)
    saveData(fresh)
    // 清零必须立刻覆盖服务器，否则下次拉取会把旧数据带回来
    void pushRemote(fresh).then((result) => {
      useGame.setState({ syncStatus: syncStatusFromPush(result) })
    })
  },
}))
