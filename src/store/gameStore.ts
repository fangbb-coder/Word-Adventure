import { create } from 'zustand'
import type { CustomBook, CustomWord, GameData, LevelResult, Settings } from '../types'
import { nextAfterCorrect, nextAfterIncorrect } from '../services/learning'
import {
  computeLevelReward,
  levelFromXp,
  petLevelFromXp,
  getDecayedFullness,
  FEED_COST,
  FEED_FULLNESS,
  FEED_PET_XP,
  FULLNESS_MAX,
} from '../services/reward'
import { createDefaultData, loadData, normalizeData, saveData, todayString } from '../services/storage'
import { fetchRemote, pushRemote, schedulePush, cancelPush, syncStatusFromPush, type SyncStatus } from '../services/sync'

interface GameActions {
  /** 记录单题结果：更新掌握度、错词本，并持久化 */
  recordAnswer: (wordId: string, correct: boolean) => void
  /** 关卡结束结算一次（幂等由调用方一次性触发保证） */
  completeLevel: (levelId: number, correct: number, total: number, markCleared?: boolean) => LevelResult
  /** 喂食：花费 10 金币，恢复 25 饱食度并给宠物加经验 */
  feedPet: () => 'ok' | 'no-coins' | 'full'
  addCustomBook: (name: string, words: CustomWord[]) => void
  updateCustomBook: (id: string, name: string, words: CustomWord[]) => void
  removeCustomBook: (id: string) => void
  updateSettings: (patch: Partial<Settings>) => void
  renamePlayer: (name: string) => void
  /** 从服务器拉取最新数据；本地更新时改为上传 */
  pullFromServer: () => Promise<void>
  reset: () => void
}

export type GameStore = GameData & GameActions & { syncStatus: SyncStatus }

function snapshot(state: GameStore): GameData {
  const {
    schemaVersion,
    nickname,
    level,
    xp,
    coins,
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
  schedulePush(data, (status) => useGame.setState({ syncStatus: status }))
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

  recordAnswer: (wordId, correct) => {
    const state = get()
    const progress = { ...state.wordProgress }
    const updated = correct
      ? nextAfterCorrect(progress[wordId])
      : nextAfterIncorrect(progress[wordId])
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

  completeLevel: (levelId, correct, total, markCleared = true) => {
    const state = get()
    const today = todayString()
    const dailyAlreadyCleared =
      !markCleared || (state.dailyTask.date === today && state.dailyTask.clearedLevels > 0)
    const reward = computeLevelReward(correct, total, dailyAlreadyCleared)
    const sessionId = `L${levelId}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`

    const totalXp = state.xp + reward.xp
    // 经验解耦：通关只影响玩家线（xp / 等级 / 金币），不再改变宠物经验

    let streak = state.streak
    if (state.lastStudyDate === today) {
      streak = Math.max(1, streak)
    } else if (state.lastStudyDate === yesterdayOf(today)) {
      streak += 1
    } else {
      streak = 1
    }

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
      sessionId,
    }

    const next: GameStore = {
      ...state,
      xp: totalXp,
      level: levelFromXp(totalXp),
      coins: state.coins + reward.coins,
      streak,
      lastStudyDate: today,
      levelClears,
      dailyTask: markCleared
        ? {
            date: today,
            clearedLevels: state.dailyTask.date === today ? state.dailyTask.clearedLevels + 1 : 1,
            claimed: state.dailyTask.claimed || !dailyAlreadyCleared,
          }
        : { ...state.dailyTask, date: today },
      claimedSessions: [...state.claimedSessions, sessionId].slice(-200),
      lastResult: result,
    }
    set(next)
    persist(next)
    return result
  },

  feedPet: () => {
    const state = get()
    const now = Date.now()
    // 用衰减后的真实饱食度判断：旧数据卡在 100 也会随天数下降，自动解锁喂食
    const currentFullness = getDecayedFullness(state.pet, now)
    if (currentFullness >= FULLNESS_MAX) return 'full'
    if (state.coins < FEED_COST) return 'no-coins'
    const petXp = state.pet.xp + FEED_PET_XP
    const next: GameStore = {
      ...state,
      coins: state.coins - FEED_COST,
      pet: {
        ...state.pet,
        fullness: Math.min(FULLNESS_MAX, currentFullness + FEED_FULLNESS),
        xp: petXp,
        level: petLevelFromXp(petXp),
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

  renamePlayer: (name) => {
    const state = get()
    const next = { ...state, nickname: name.trim() || '小冒险家' }
    set(next)
    persist(next)
  },

  pullFromServer: async () => {
    const remote = await fetchRemote()
    const localData = loadData()
    if (!remote) {
      if (!localData.updatedAt) {
        // 服务器与本地都还没有数据，保持待同步状态，避免首次打开就显示离线
        set({ syncStatus: 'idle' })
        return
      }
      const result = await pushRemote(localData)
      set({ syncStatus: syncStatusFromPush(result) })
      return
    }
    const remoteData = normalizeData(remote.data)
    if ((remoteData.updatedAt ?? '') >= (localData.updatedAt ?? '')) {
      // 服务器更新：丢弃本地尚未发出的旧数据，避免回写覆盖
      cancelPush()
      set({ ...remoteData, syncStatus: 'synced' })
      saveData(remoteData)
    } else {
      const result = await pushRemote(localData)
      set({ syncStatus: syncStatusFromPush(result) })
    }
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
