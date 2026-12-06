import { logout } from './auth'
import { clearStorageUser } from './storage'
import { useGame } from '../store/gameStore'

/** 退出当前账号：作废会话、清空内存数据后回到登录页（登录页会重新加载应用） */
export async function exitToLogin(): Promise<void> {
  await logout()
  clearStorageUser()
  useGame.getState().deactivateUser()
  window.location.hash = '#/'
  window.location.reload()
}