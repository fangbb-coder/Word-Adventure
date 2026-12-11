import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import LandscapeKeyboard, { SystemKeyboardSwitch } from '../components/LandscapeKeyboard'
import { PageShell, TopBar } from '../components/Common'
import { createUser, deleteUser, fetchUsers, resetUserPassword, type AccountUser } from '../services/auth'
import type { SessionUser } from '../types'
import { useTextInputKeyboard } from '../utils/orientation'

type Field = 'username' | 'password' | 'reset'

function formatLastLogin(iso: string): string {
  if (!iso) return '从未登录'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '未知'
  return date.toLocaleString('zh-CN', { hour12: false })
}

export default function AdminPage({ user }: { user: SessionUser }) {
  const navigate = useNavigate()
  const { landscape, virtualKeyboard, systemKeyboard, setSystemKeyboard } = useTextInputKeyboard()
  const [users, setUsers] = useState<AccountUser[]>([])
  const [listMessage, setListMessage] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [activeField, setActiveField] = useState<Field>('username')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  // 行内操作：重置密码 / 删除账号
  const [resetting, setResetting] = useState<string | null>(null)
  const [resetPassword, setResetPassword] = useState('')
  const [rowBusy, setRowBusy] = useState(false)
  const [rowMessage, setRowMessage] = useState<{ user: string; text: string; error: boolean } | null>(null)

  const adminCount = users.filter((item) => item.role === 'admin').length

  const loadUsers = useCallback(async () => {
    const result = await fetchUsers()
    if (result.ok) {
      setUsers(result.users)
      setListMessage('')
      return
    }
    setListMessage(
      result.reason === 'unauthorized'
        ? '登录已过期，请重新登录'
        : result.reason === 'forbidden'
          ? '只有超级管理员可以查看用户'
          : '无法连接服务器，请稍后重试',
    )
  }, [])

  useEffect(() => {
    void loadUsers()
  }, [loadUsers])

  const input = activeField === 'username' ? username : activeField === 'password' ? password : resetPassword

  function applyInput(next: string) {
    if (activeField === 'username') setUsername(next.slice(0, 20))
    else if (activeField === 'password') setPassword(next.slice(0, 64))
    else setResetPassword(next.slice(0, 64))
    setMessage('')
    setError(false)
  }

  function startReset(username: string) {
    const closing = resetting === username
    setResetting(closing ? null : username)
    setResetPassword('')
    // 关闭行内重置后，键盘焦点必须回到新建账号字段，不能继续写隐藏的 resetPassword
    setActiveField(closing ? 'username' : 'reset')
    setRowMessage(null)
  }

  async function handleResetPassword(username: string) {
    if (!resetPassword || rowBusy) return
    setRowBusy(true)
    setRowMessage(null)
    const result = await resetUserPassword(username, resetPassword)
    setRowBusy(false)
    if (result.ok) {
      setRowMessage({ user: username, text: `已重置 ${username} 的密码`, error: false })
      setResetting(null)
      setResetPassword('')
      setActiveField('username')
    } else {
      const text =
        result.reason === 'invalid-password'
          ? '密码需为 6-64 位'
          : result.reason === 'not-found'
            ? '用户不存在'
            : result.reason === 'unauthorized'
              ? '登录已过期，请重新登录'
              : result.reason === 'forbidden'
                ? '只有超级管理员可以重置密码'
                : '操作失败，请稍后重试'
      setRowMessage({ user: username, text, error: true })
    }
  }

  async function handleDelete(username: string) {
    if (rowBusy) return
    if (!window.confirm(`确定删除账号「${username}」？该账号的学习数据将一并删除，无法恢复。`)) return
    setRowBusy(true)
    setRowMessage(null)
    const result = await deleteUser(username)
    setRowBusy(false)
    if (result.ok) {
      setRowMessage({ user: username, text: `已删除账号 ${username}`, error: false })
      void loadUsers()
    } else {
      const text =
        result.reason === 'self'
          ? '不能删除自己'
          : result.reason === 'last-admin'
            ? '不能删除最后一个管理员'
            : result.reason === 'not-found'
              ? '用户不存在'
              : result.reason === 'unauthorized'
                ? '登录已过期，请重新登录'
                : result.reason === 'forbidden'
                  ? '只有超级管理员可以删除账号'
                  : '操作失败，请稍后重试'
      setRowMessage({ user: username, text, error: true })
    }
  }

  async function submit() {
    if (busy) return
    const name = username.trim()
    if (!name || !password) {
      setMessage('请输入用户名和密码')
      setError(true)
      return
    }
    setBusy(true)
    const result = await createUser(name, password)
    setBusy(false)
    if (result.ok) {
      setUsername('')
      setPassword('')
      setActiveField('username')
      setMessage(`已创建账号 ${result.user.username}，可以用它登录学习`)
      setError(false)
      void loadUsers()
      return
    }
    setError(true)
    const text: Record<typeof result.reason, string> = {
      'invalid-username': '用户名需为 2-20 位字母、数字或下划线',
      'invalid-password': '密码需为 6-64 位',
      exists: '该用户名已存在，请换一个',
      unauthorized: '登录已过期，请重新登录',
      forbidden: '只有超级管理员可以创建账号',
      offline: '无法连接服务器，请检查网络',
    }
    setMessage(text[result.reason])
  }

  if (user.role !== 'admin') {
    return (
      <PageShell narrow>
        <TopBar title="用户管理" />
        <section className="card px-6 py-8 text-center">
          <p className="text-4xl">🔒</p>
          <h2 className="mt-2 text-lg font-extrabold">无权访问</h2>
          <p className="mt-1 text-xs text-[var(--color-ink-soft)]">只有超级管理员可以管理用户。</p>
          <button type="button" onClick={() => navigate('/')} className="btn-primary mt-4 h-11 w-full">
            返回首页
          </button>
        </section>
      </PageShell>
    )
  }

  return (
    <PageShell narrow>
      {/* 超管登录后的起始页，没有上一页可返回；退出入口在全局账号条上 */}
      <TopBar title="用户管理" back={false} />

      <section className="card mb-4 px-5 py-4">
        <h2 className="text-sm font-extrabold">新建账号</h2>
        <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
          新账号登录后拥有独立的学习进度和宠物数据，互不影响。
        </p>

        <label className="mt-3 block text-xs font-bold text-[var(--color-ink-soft)]" htmlFor="new-username">
          用户名
        </label>
        <input
          id="new-username"
          value={username}
          onChange={(event) => {
            setUsername(event.target.value.slice(0, 20))
            setMessage('')
            setError(false)
          }}
          onFocus={() => setActiveField('username')}
          readOnly={virtualKeyboard}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="2-20 位字母、数字或下划线"
          className={`mt-1 h-11 w-full rounded-xl border-2 bg-white px-3 text-sm outline-none ${
            virtualKeyboard && activeField === 'username'
              ? 'border-[var(--color-primary)]'
              : 'border-white focus:border-[var(--color-primary)]'
          }`}
        />

        <label className="mt-3 block text-xs font-bold text-[var(--color-ink-soft)]" htmlFor="new-password">
          密码
        </label>
        <input
          id="new-password"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value.slice(0, 64))
            setMessage('')
            setError(false)
          }}
          onFocus={() => setActiveField('password')}
          readOnly={virtualKeyboard}
          type="password"
          autoComplete="new-password"
          placeholder="6-64 位，建议含字母和数字"
          className={`mt-1 h-11 w-full rounded-xl border-2 bg-white px-3 text-sm outline-none ${
            virtualKeyboard && activeField === 'password'
              ? 'border-[var(--color-primary)]'
              : 'border-white focus:border-[var(--color-primary)]'
          }`}
        />
        <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
          建议包含字母和数字，6-64 位（仅提示，不强制）。
        </p>

        {landscape && (
  <SystemKeyboardSwitch enabled={systemKeyboard} onChange={setSystemKeyboard} />
)}
{virtualKeyboard && (
          <LandscapeKeyboard
            allowCase
            onKey={(key) => applyInput(input + key)}
            onDelete={() => {
              if (activeField === 'username') setUsername((value) => value.slice(0, -1))
              else if (activeField === 'password') setPassword((value) => value.slice(0, -1))
              else setResetPassword((value) => value.slice(0, -1))
              setMessage('')
              setError(false)
            }}
          />
        )}

        {message && (
          <p className={`mt-2 text-xs font-bold ${error ? 'text-[#c0392b]' : 'text-[var(--color-primary-deep)]'}`}>
            {message}
          </p>
        )}

        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy}
          className="btn-primary mt-3 h-11 w-full"
        >
          {busy ? '创建中…' : '创建账号'}
        </button>
      </section>

      <section className="card px-5 py-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold">已有账号</h2>
          <button type="button" onClick={() => void loadUsers()} className="btn-soft h-8 px-3 text-xs">
            刷新
          </button>
        </div>
        {listMessage && <p className="mt-2 text-xs font-bold text-[#c0392b]">{listMessage}</p>}
        <div className="mt-2 space-y-2">
          {users.map((item) => {
            const isSelf = item.username === user.username
            const isLastAdmin = item.role === 'admin' && adminCount <= 1
            const cannotDelete = isSelf || isLastAdmin
            const deleteTitle = isSelf ? '不能删除自己' : isLastAdmin ? '不能删除最后一个管理员' : ''
            return (
              <div key={item.username} className="rounded-2xl bg-white/70 px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-extrabold">{item.username}</span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        item.role === 'admin'
                          ? 'bg-[#fff3d6] text-[#a4711b]'
                          : 'bg-white text-[var(--color-ink-soft)]'
                      }`}
                    >
                      {item.role === 'admin' ? '超级管理员' : '普通用户'}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => startReset(item.username)}
                      className="btn-soft h-8 px-2 text-xs"
                    >
                      重置密码
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.username)}
                      disabled={cannotDelete || rowBusy}
                      title={deleteTitle}
                      className="h-8 rounded-xl px-2 text-xs font-bold text-[#c0392b] disabled:opacity-40"
                    >
                      删除
                    </button>
                  </div>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--color-ink-soft)]">
                  <span>上次登录：{formatLastLogin(item.lastLoginAt)}</span>
                  <span>闯关：{item.clearedLevels} 关</span>
                </div>
                {resetting === item.username && (
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      value={resetPassword}
                      onChange={(event) => {
                        setResetPassword(event.target.value.slice(0, 64))
                        setRowMessage(null)
                      }}
                      onFocus={() => setActiveField('reset')}
                      readOnly={virtualKeyboard}
                      type="password"
                      autoComplete="new-password"
                      placeholder="新密码 6-64 位，建议含字母和数字"
                      className={`h-9 flex-1 rounded-xl border-2 bg-white px-3 text-sm outline-none ${
                        virtualKeyboard && activeField === 'reset'
                          ? 'border-[var(--color-primary)]'
                          : 'border-white focus:border-[var(--color-primary)]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => void handleResetPassword(item.username)}
                      disabled={rowBusy}
                      className="btn-primary h-9 px-3 text-xs"
                    >
                      {rowBusy ? '…' : '确认'}
                    </button>
                  </div>
                )}
                {rowMessage && rowMessage.user === item.username && (
                  <p
                    className={`mt-1 text-xs font-bold ${
                      rowMessage.error ? 'text-[#c0392b]' : 'text-[var(--color-primary-deep)]'
                    }`}
                  >
                    {rowMessage.text}
                  </p>
                )}
              </div>
            )
          })}
          {users.length === 0 && !listMessage && (
            <p className="text-xs text-[var(--color-ink-soft)]">暂无账号</p>
          )}
        </div>
      </section>
    </PageShell>
  )
}
