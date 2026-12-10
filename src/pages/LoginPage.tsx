import { useState } from 'react'
import LandscapeKeyboard, { SystemKeyboardSwitch } from '../components/LandscapeKeyboard'
import { PageShell } from '../components/Common'
import { login } from '../services/auth'
import type { SessionUser } from '../types'
import { useTextInputKeyboard } from '../utils/orientation'

type Field = 'username' | 'password'

export default function LoginPage({
  offline,
  onLoggedIn,
}: {
  offline: boolean
  onLoggedIn: (user: SessionUser) => void
}) {
  // 默认使用应用内键盘；需要中文、下划线或特殊符号时可切换系统输入法
  const { landscape, virtualKeyboard, systemKeyboard, setSystemKeyboard } = useTextInputKeyboard()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [activeField, setActiveField] = useState<Field>('username')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(offline)

  const input = activeField === 'username' ? username : password

  function applyInput(next: string) {
    if (activeField === 'username') setUsername(next.slice(0, 20))
    else setPassword(next.slice(0, 64))
    setMessage('')
    setFailed(false)
  }

  async function submit() {
    if (busy) return
    const name = username.trim()
    if (!name || !password) {
      setMessage('请输入用户名和密码')
      return
    }
    setBusy(true)
    const result = await login(name, password)
    setBusy(false)
    if (result.ok) {
      setPassword('')
      onLoggedIn(result.user)
      return
    }
    if (result.reason === 'rate-limited') setMessage('尝试次数过多，请稍后再试')
    else if (result.reason === 'offline') setMessage('无法连接服务器，请检查网络后重试')
    else setMessage('用户名或密码不正确')
    setFailed(result.reason !== 'rate-limited')
  }

  return (
    <PageShell narrow>
      {/* 竖屏：单栏居中（键盘不渲染）；横屏：左表单 + 右内置键盘两栏 */}
      <div className="login-layout mx-auto mt-6 w-full max-w-sm">
        <div className="login-panel">
        <header className="mb-5 text-center">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--color-ink-soft)]">Fox Words</p>
          <h1 className="text-2xl font-extrabold">小狐狸背单词</h1>
          <p className="mt-1 text-xs text-[var(--color-ink-soft)]">登录后继续你的学习进度</p>
        </header>

        <form
          className="card px-5 py-6"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <label className="block text-xs font-bold text-[var(--color-ink-soft)]" htmlFor="login-username">
            用户名
          </label>
          <input
            id="login-username"
            value={username}
            onChange={(event) => {
              setUsername(event.target.value.slice(0, 20))
              setMessage('')
              setFailed(false)
            }}
            onFocus={() => setActiveField('username')}
            readOnly={virtualKeyboard}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="字母、数字或下划线"
            className={`mt-1 h-11 w-full rounded-xl border-2 bg-white px-3 text-sm outline-none ${
              virtualKeyboard && activeField === 'username'
                ? 'border-[var(--color-primary)]'
                : 'border-white focus:border-[var(--color-primary)]'
            }`}
          />

          <label
            className="mt-3 block text-xs font-bold text-[var(--color-ink-soft)]"
            htmlFor="login-password"
          >
            密码
          </label>
          <input
            id="login-password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value.slice(0, 64))
              setMessage('')
              setFailed(false)
            }}
            onFocus={() => setActiveField('password')}
            readOnly={virtualKeyboard}
            type="password"
            autoComplete="current-password"
            placeholder="请输入密码"
            className={`mt-1 h-11 w-full rounded-xl border-2 bg-white px-3 text-sm outline-none ${
              virtualKeyboard && activeField === 'password'
                ? 'border-[var(--color-primary)]'
                : 'border-white focus:border-[var(--color-primary)]'
            }`}
          />

          {(message || failed) && (
            <p className="mt-2 text-xs font-bold text-[#c0392b]">
              {message || '服务器暂时无法连接，请稍后重试'}
            </p>
          )}

          <button type="submit" disabled={busy} className="btn-primary mt-4 h-12 w-full text-base">
            {busy ? '登录中…' : '登录'}
          </button>

          <p className="mt-3 text-center text-[11px] text-[var(--color-ink-soft)]">
            还没有账号？请让家长用超级管理员账号登录后创建。
          </p>
        </form>
        </div>

        {landscape && (
  <SystemKeyboardSwitch enabled={systemKeyboard} onChange={setSystemKeyboard} />
)}
{virtualKeyboard && (
          <div className="login-keyboard">
            <LandscapeKeyboard
              allowCase
              onKey={(key) => applyInput(input + key)}
              onDelete={() => {
                if (activeField === 'username') setUsername((value) => value.slice(0, -1))
                else setPassword((value) => value.slice(0, -1))
                setMessage('')
                setFailed(false)
              }}
            />
          </div>
        )}
      </div>
    </PageShell>
  )
}
