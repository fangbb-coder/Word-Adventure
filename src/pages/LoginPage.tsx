import { useState } from 'react'
import LandscapeKeyboard, { SystemKeyboardSwitch } from '../components/LandscapeKeyboard'
import { PageShell } from '../components/Common'
import { login, register } from '../services/auth'
import type { SessionUser } from '../types'
import { useTextInputKeyboard } from '../utils/orientation'

type Field = 'username' | 'password' | 'confirm'
type Mode = 'login' | 'register'

/** 与后端保持一致：恰好 6 位 ASCII 字母数字，且字母和数字都必须出现 */
const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*[0-9])[A-Za-z0-9]{6}$/

export default function LoginPage({
  offline,
  onLoggedIn,
}: {
  offline: boolean
  onLoggedIn: (user: SessionUser) => void
}) {
  // 默认使用应用内键盘；需要中文、下划线或特殊符号时可切换系统输入法
  const { landscape, virtualKeyboard, systemKeyboard, setSystemKeyboard } = useTextInputKeyboard()
  const [mode, setMode] = useState<Mode>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [activeField, setActiveField] = useState<Field>('username')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(offline)

  const input =
    activeField === 'username' ? username : activeField === 'password' ? password : confirmPassword

  function clearFeedback() {
    setMessage('')
    setFailed(false)
  }

  function applyInput(next: string) {
    if (activeField === 'username') setUsername(next.slice(0, 20))
    else if (activeField === 'password') setPassword(next.slice(0, mode === 'register' ? 6 : 64))
    else setConfirmPassword(next.slice(0, 6))
    clearFeedback()
  }

  function deleteInput() {
    if (activeField === 'username') setUsername((value) => value.slice(0, -1))
    else if (activeField === 'password') setPassword((value) => value.slice(0, -1))
    else setConfirmPassword((value) => value.slice(0, -1))
    clearFeedback()
  }

  function switchMode(next: Mode) {
    if (busy || next === mode) return
    setMode(next)
    setConfirmPassword('')
    clearFeedback()
    setActiveField('username')
  }

  async function submit() {
    if (busy) return
    const name = username.trim()
    if (!name || !password) {
      setMessage('请输入用户名和密码')
      return
    }
    if (mode === 'register') {
      if (!PASSWORD_RULE.test(password)) {
        setMessage('密码需为 6 位，且同时包含字母和数字')
        return
      }
      if (password !== confirmPassword) {
        setMessage('两次输入的密码不一致')
        return
      }
    }
    setBusy(true)
    const result = mode === 'register' ? await register(name, password) : await login(name, password)
    setBusy(false)
    if (result.ok) {
      setPassword('')
      setConfirmPassword('')
      onLoggedIn(result.user)
      return
    }
    if (mode === 'register') {
      if (result.reason === 'daily-limit') {
        setMessage('因安全策略限制，当前网络今天注册用户较多，请明天再试')
      } else if (result.reason === 'rate-limited') {
        setMessage('尝试次数过多，请稍后再试')
      } else if (result.reason === 'invalid-username') {
        setMessage('用户名需为 2-20 位字母、数字或下划线')
      } else if (result.reason === 'invalid-password') {
        setMessage('密码需为 6 位，且同时包含字母和数字')
      } else if (result.reason === 'rejected') {
        setMessage('注册失败，请更换用户名或稍后重试')
      } else {
        setMessage('无法连接服务器，请检查网络后重试')
      }
      setFailed(result.reason !== 'daily-limit' && result.reason !== 'rate-limited')
      return
    }
    if (result.reason === 'rate-limited') setMessage('尝试次数过多，请稍后再试')
    else if (result.reason === 'offline') setMessage('无法连接服务器，请检查网络后重试')
    else setMessage('用户名或密码不正确')
    setFailed(result.reason !== 'rate-limited')
  }

  const fieldClass = (field: Field) =>
    `mt-1 h-11 w-full rounded-xl border-2 bg-white px-3 text-sm outline-none ${
      virtualKeyboard && activeField === field
        ? 'border-[var(--color-primary)]'
        : 'border-white focus:border-[var(--color-primary)]'
    }`

  return (
    <PageShell narrow>
      {/* 竖屏：单栏居中（键盘不渲染）；横屏：左表单 + 右内置键盘两栏 */}
      <div className="login-layout mx-auto mt-6 w-full max-w-sm">
        <div className="login-panel">
        <header className="mb-5 text-center">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--color-ink-soft)]">Fox Words</p>
          <h1 className="text-2xl font-extrabold">小狐狸背单词</h1>
          <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
            {mode === 'register' ? '创建账号，开始你的学习冒险' : '登录后继续你的学习进度'}
          </p>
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
              clearFeedback()
            }}
            onFocus={() => setActiveField('username')}
            readOnly={virtualKeyboard}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="字母、数字或下划线"
            className={fieldClass('username')}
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
              setPassword(event.target.value.slice(0, mode === 'register' ? 6 : 64))
              clearFeedback()
            }}
            onFocus={() => setActiveField('password')}
            readOnly={virtualKeyboard}
            type="password"
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            placeholder={mode === 'register' ? '6 位，含字母和数字' : '请输入密码'}
            className={fieldClass('password')}
          />

          {mode === 'register' && (
            <>
              <label
                className="mt-3 block text-xs font-bold text-[var(--color-ink-soft)]"
                htmlFor="login-confirm"
              >
                确认密码
              </label>
              <input
                id="login-confirm"
                value={confirmPassword}
                onChange={(event) => {
                  setConfirmPassword(event.target.value.slice(0, 6))
                  clearFeedback()
                }}
                onFocus={() => setActiveField('confirm')}
                readOnly={virtualKeyboard}
                type="password"
                autoComplete="new-password"
                placeholder="再输入一次密码"
                className={fieldClass('confirm')}
              />
            </>
          )}

          {(message || failed) && (
            <p className="mt-2 text-xs font-bold text-[#c0392b]">
              {message || '服务器暂时无法连接，请稍后重试'}
            </p>
          )}

          <button type="submit" disabled={busy} className="btn-primary mt-4 h-12 w-full text-base">
            {busy
              ? mode === 'register'
                ? '注册中…'
                : '登录中…'
              : mode === 'register'
                ? '注册'
                : '登录'}
          </button>

          {mode === 'register' ? (
            <p className="mt-3 text-center text-[11px] text-[var(--color-ink-soft)]">
              已有账号？
              <button
                type="button"
                className="font-bold text-[var(--color-primary)] underline"
                onClick={() => switchMode('login')}
              >
                返回登录
              </button>
            </p>
          ) : (
            <p className="mt-3 text-center text-[11px] text-[var(--color-ink-soft)]">
              还没有账号？
              <button
                type="button"
                className="font-bold text-[var(--color-primary)] underline"
                onClick={() => switchMode('register')}
              >
                注册新账号
              </button>
            </p>
          )}
        </form>
        </div>

        {landscape && (
  <SystemKeyboardSwitch enabled={systemKeyboard} onChange={setSystemKeyboard} />
)}
{virtualKeyboard && (
          <div className="login-keyboard">
            <LandscapeKeyboard allowCase onKey={(key) => applyInput(input + key)} onDelete={deleteInput} />
          </div>
        )}
      </div>
    </PageShell>
  )
}
