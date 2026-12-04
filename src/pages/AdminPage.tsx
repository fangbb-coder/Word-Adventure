import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import LandscapeKeyboard from '../components/LandscapeKeyboard'
import { PageShell, TopBar } from '../components/Common'
import { createUser, fetchUsers, type AccountUser } from '../services/auth'
import type { SessionUser } from '../types'
import { useEffectiveOrientation } from '../utils/orientation'

type Field = 'username' | 'password'

export default function AdminPage({ user }: { user: SessionUser }) {
  const navigate = useNavigate()
  const virtualKeyboard = useEffectiveOrientation() !== 'portrait'
  const [users, setUsers] = useState<AccountUser[]>([])
  const [listMessage, setListMessage] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [activeField, setActiveField] = useState<Field>('username')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)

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

  const input = activeField === 'username' ? username : password

  function applyInput(next: string) {
    if (activeField === 'username') setUsername(next.slice(0, 20))
    else setPassword(next.slice(0, 64))
    setMessage('')
    setError(false)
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
      <TopBar title="用户管理" />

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
          type="text"
          autoComplete="new-password"
          placeholder="6-64 位"
          className={`mt-1 h-11 w-full rounded-xl border-2 bg-white px-3 text-sm outline-none ${
            virtualKeyboard && activeField === 'password'
              ? 'border-[var(--color-primary)]'
              : 'border-white focus:border-[var(--color-primary)]'
          }`}
        />

        {virtualKeyboard && (
          <LandscapeKeyboard
            allowCase
            onKey={(key) => applyInput(input + key)}
            onDelete={() => applyInput(input.slice(0, -1))}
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
          {users.map((item) => (
            <div key={item.username} className="flex items-center justify-between rounded-2xl bg-white/70 px-3 py-2">
              <span className="text-sm font-extrabold">{item.username}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  item.role === 'admin'
                    ? 'bg-[#fff3d6] text-[#a4711b]'
                    : 'bg-white text-[var(--color-ink-soft)]'
                }`}
              >
                {item.role === 'admin' ? '超级管理员' : '普通用户'}
              </span>
            </div>
          ))}
          {users.length === 0 && !listMessage && (
            <p className="text-xs text-[var(--color-ink-soft)]">暂无账号</p>
          )}
        </div>
      </section>
    </PageShell>
  )
}
