import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { PageShell, TopBar } from '../components/Common'
import LandscapeKeyboard from '../components/LandscapeKeyboard'
import TextbookPicker from '../components/TextbookPicker'
import { DEFAULT_TEXTBOOK_ID } from '../data/textbooks'
import { logout } from '../services/auth'
import { speakWord } from '../services/speech'
import { clearStorageUser, loadData, todayString } from '../services/storage'
import { fetchRemote, importRemote } from '../services/sync'
import { useGame } from '../store/gameStore'
import { useTextbook } from '../store/textbookStore'
import { orderedUnits } from '../utils/course'
import { useEffectiveOrientation } from '../utils/orientation'
import { parseWordCsv, type CsvParseResult } from '../utils/csv'
import type { SessionUser, TextbookMeta } from '../types'

export default function ParentPage({ user }: { user: SessionUser }) {
  const game = useGame()
  const navigate = useNavigate()
  const textbook = useTextbook((state) => state.textbook)
  const textbookLoading = useTextbook((state) => state.loading)
  const selectTextbook = useTextbook((state) => state.selectTextbook)
  const [switching, setSwitching] = useState(false)
  // lebao 账号的教材固定为默认册（服务端也会强制纠正），界面同步锁定避免误操作
  const isTextbookLocked = user.username === 'lebao'
  // 横屏禁用系统输入法，改用应用内键盘（伪横屏下系统键盘不会旋转）
  const virtualKeyboard = useEffectiveOrientation() !== 'portrait'
  const [unlocked, setUnlocked] = useState(false)
  const [pin, setPin] = useState('')
  const [pinError, setPinError] = useState('')

  const [bookName, setBookName] = useState('')
  const [csvText, setCsvText] = useState('')
  const [parsed, setParsed] = useState<CsvParseResult | null>(null)
  const [importMessage, setImportMessage] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmReset, setConfirmReset] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  // 默认 PIN 不安全：解锁后强制先改 PIN 才能看到内容
  const [forcePinChange, setForcePinChange] = useState(false)
  const [forcePin, setForcePin] = useState('')
  const [forcePin2, setForcePin2] = useState('')
  const [forceActive, setForceActive] = useState<'pin' | 'pin2'>('pin')
  const [backupMessage, setBackupMessage] = useState('')
  const [backupBusy, setBackupBusy] = useState(false)

  async function handleLogout() {
    setLoggingOut(true)
    await logout()
    clearStorageUser()
    useGame.getState().deactivateUser()
    window.location.hash = '#/'
    window.location.reload()
  }

  const stats = useMemo(() => {
    const progressList = Object.values(game.wordProgress)
    const correct = progressList.reduce((sum, item) => sum + item.correctCount, 0)
    const incorrect = progressList.reduce((sum, item) => sum + item.incorrectCount, 0)
    const attempts = correct + incorrect
    const due = textbook.words.filter((word) => {
      const item = game.wordProgress[word.id]
      // 只统计已学过且到期的词
      if (!item) return false
      return !item.nextReviewAt || new Date(item.nextReviewAt).getTime() <= Date.now()
    }).length
    const topWrong = progressList
      .filter((item) => item.incorrectCount > 0)
      .sort((a, b) => b.incorrectCount - a.incorrectCount)
      .slice(0, 10)
      .map((item) => ({ id: item.wordId, count: item.incorrectCount }))
    return { correct, incorrect, attempts, due, topWrong }
  }, [game.wordProgress, textbook.words])

  /** 近 7 天每天练习过的单词数，用于学习曲线柱状图 */
  const weekly = useMemo(() => {
    const days: { date: string; label: string; count: number }[] = []
    const today = new Date()
    for (let i = 6; i >= 0; i--) {
      const date = new Date(today)
      date.setDate(today.getDate() - i)
      const dateStr = todayString(date)
      const count = Object.values(game.wordProgress).filter(
        (item) => item.lastPracticedAt && item.lastPracticedAt.slice(0, 10) === dateStr,
      ).length
      days.push({ date: dateStr, label: `${date.getMonth() + 1}/${date.getDate()}`, count })
    }
    return days
  }, [game.wordProgress])

  function tryUnlock() {
    if (pin === game.settings.pin) {
      setUnlocked(true)
      setPinError('')
      // 仍是默认 PIN：必须先修改，防止任何人用 1234 进入家长中心
      if (game.settings.pin === '1234') {
        setForcePin('')
        setForcePin2('')
        setForceActive('pin')
        setForcePinChange(true)
      }
    } else {
      setPinError('密码不正确，请重试')
    }
  }

  function confirmForcePin() {
    if (forcePin.length < 4) {
      setPinError('新密码至少 4 位数字')
      return
    }
    if (forcePin !== forcePin2) {
      setPinError('两次输入的密码不一致')
      return
    }
    if (forcePin === '1234') {
      setPinError('不能继续使用默认密码 1234')
      return
    }
    game.updateSettings({ pin: forcePin })
    setForcePin('')
    setForcePin2('')
    setPinError('')
    setForcePinChange(false)
  }

  function download(filename: string, text: string) {
    const blob = new Blob([text], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    URL.revokeObjectURL(url)
  }

  /** 导出当前账号的学习数据为 JSON 备份文件 */
  async function handleExport() {
    setBackupMessage('')
    // 优先导出服务器上的最新数据；离线时回退到本地缓存
    const remote = await fetchRemote()
    const data = remote?.data ?? loadData()
    const stamp = todayString()
    download(
      `foxwords-backup-${user.username}-${stamp}.json`,
      JSON.stringify({ exportedAt: new Date().toISOString(), data }, null, 2),
    )
    setBackupMessage('备份已导出，请妥善保存该文件')
  }

  /** 选择备份文件并恢复到当前账号（会覆盖现有学习数据） */
  async function handleImportBackup(file: File | undefined) {
    if (!file || backupBusy) return
    setBackupBusy(true)
    setBackupMessage('')
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      // 兼容两种格式：{ data } 包装 或 裸 GameData
      const data = parsed?.data ?? parsed
      const result = await importRemote(data)
      if (result === 'ok') {
        // 导入覆盖了服务器，拉取一次让本地与服务器一致
        await useGame.getState().pullFromServer()
        setBackupMessage('备份已导入，学习数据已恢复')
      } else if (result === 'unauthorized') {
        setBackupMessage('登录已过期，请重新登录后再试')
      } else {
        setBackupMessage('导入失败，请确认是本应用导出的备份文件，且网络正常')
      }
    } catch {
      setBackupMessage('文件解析失败，请确认是有效的 JSON 备份')
    } finally {
      setBackupBusy(false)
    }
  }

  /** 清零全部数据并同步到服务器，然后回到首页重新开始 */
  function handleReset() {
    game.reset()
    setConfirmReset(false)
    navigate('/', { replace: true })
  }

  /**
   * 确认切换教材：先加载词库，再把教材与起始单元写入设置。
   * 学习进度按词条 id 记录，不同教材的 id 体系不同，
   * 因此切换时清空进度，避免旧教材的进度错误地套用到新教材上。
   */
  async function handleSelectTextbook(book: TextbookMeta, startUnit: number) {
    if (switching) return
    setSwitching(true)
    // 先记下切换前的教材：进度按词条 id 记录，换教材后旧 id 的进度不再适用
    const previousId = useTextbook.getState().textbook.id
    await selectTextbook(book.id)
    const current = useTextbook.getState()
    if (current.error || current.textbook.id !== book.id) {
      setSwitching(false)
      window.alert('教材加载失败，请检查网络后重试')
      return
    }
    game.updateSettings({ textbookId: book.id, startUnit })
    if (previousId !== book.id) {
      game.resetProgress()
    }
    setSwitching(false)
    window.alert('已切换到：' + book.version + '\n从 Unit ' + startUnit + ' 开始学习')
  }

  function parseInput() {
    const result = parseWordCsv(csvText)
    setParsed(result)
    setImportMessage('')
  }

  function saveBook() {
    if (!parsed || parsed.words.length === 0) {
      setImportMessage('没有可保存的单词，请先解析')
      return
    }
    const now = Date.now()
    game.addCustomBook(
      bookName.trim() || '我的词表',
      parsed.words.map((word, index) => ({
        id: `cw-${now}-${index}`,
        word: word.word,
        meaning: word.meaning,
        phonetic: word.phonetic,
      })),
    )
    setBookName('')
    setCsvText('')
    setParsed(null)
    setImportMessage('词表已保存，可从词表直接开始练习')
  }

  async function readFile(file: File | undefined) {
    if (!file) return
    try {
      const text = await file.text()
      setCsvText(text)
      setParsed(parseWordCsv(text))
      setImportMessage('')
    } catch {
      setImportMessage('文件读取失败，请确认是 CSV 文本文件')
    }
  }

  if (!unlocked) {
    return (
      <PageShell>
        <TopBar title="家长中心" />
        {/* 教材选择不敏感，放在 PIN 门之外：新账号还没设密码时也能选教材 */}
        <div className="mb-4">
          <TextbookPicker
            currentId={game.settings.textbookId ?? DEFAULT_TEXTBOOK_ID}
            currentStartUnit={game.settings.startUnit}
            onConfirm={(book, startUnit) => void handleSelectTextbook(book, startUnit)}
            busy={switching || textbookLoading}
            locked={isTextbookLocked}
          />
        </div>
        <section className="card px-6 py-8 text-center">
          <div className="text-4xl">🔒</div>
          <h2 className="mt-2 text-lg font-extrabold">请输入家长密码</h2>
          <input
            value={pin}
            onChange={(event) => {
              setPin(event.target.value.replace(/\D/g, '').slice(0, 6))
              setPinError('')
            }}
            readOnly={virtualKeyboard}
            inputMode="numeric"
            type="password"
            placeholder="····"
            className="mt-4 h-12 w-40 rounded-2xl border-2 border-white bg-white/90 text-center text-xl font-extrabold tracking-[0.4em] outline-none focus:border-[var(--color-primary)]"
          />
          {virtualKeyboard && (
            <div className="mx-auto mt-2 max-w-sm">
              <LandscapeKeyboard
                layout="numeric"
                onKey={(key) => {
                  setPin((prev) => (prev.length >= 6 ? prev : prev + key))
                  setPinError('')
                }}
                onDelete={() => {
                  setPin((prev) => prev.slice(0, -1))
                  setPinError('')
                }}
              />
            </div>
          )}
          {pinError && <p className="mt-2 text-xs font-bold text-[#c0392b]">{pinError}</p>}
          <button type="button" onClick={tryUnlock} className="btn-primary mt-4 h-12 w-full">
            进入家长中心
          </button>
        </section>
      </PageShell>
    )
  }

  if (forcePinChange) {
    return (
      <PageShell>
        <TopBar title="家长中心" />
        <section className="card px-6 py-8 text-center">
          <div className="text-4xl">⚠️</div>
          <h2 className="mt-2 text-lg font-extrabold">请先修改家长密码</h2>
          <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
            默认密码 1234 不安全，设置 4-6 位新密码后才能进入家长中心。
          </p>
          <input
            value={forcePin}
            onChange={(event) => {
              setForcePin(event.target.value.replace(/\D/g, '').slice(0, 6))
              setPinError('')
            }}
            onFocus={() => setForceActive('pin')}
            readOnly={virtualKeyboard}
            inputMode="numeric"
            type="password"
            placeholder="新密码（4-6 位数字）"
            className={`mt-4 h-12 w-full rounded-2xl border-2 bg-white/90 text-center text-xl font-extrabold tracking-[0.3em] outline-none ${
              virtualKeyboard && forceActive === 'pin' ? 'border-[var(--color-primary)]' : 'border-white'
            }`}
          />
          <input
            value={forcePin2}
            onChange={(event) => {
              setForcePin2(event.target.value.replace(/\D/g, '').slice(0, 6))
              setPinError('')
            }}
            onFocus={() => setForceActive('pin2')}
            readOnly={virtualKeyboard}
            inputMode="numeric"
            type="password"
            placeholder="再次输入"
            className={`mt-2 h-12 w-full rounded-2xl border-2 bg-white/90 text-center text-xl font-extrabold tracking-[0.3em] outline-none ${
              virtualKeyboard && forceActive === 'pin2' ? 'border-[var(--color-primary)]' : 'border-white'
            }`}
          />
          {virtualKeyboard && (
            <div className="mx-auto mt-2 max-w-sm">
              <LandscapeKeyboard
                layout="numeric"
                onKey={(key) => {
                  const setter = forceActive === 'pin' ? setForcePin : setForcePin2
                  setter((prev) => (prev.length >= 6 ? prev : prev + key))
                  setPinError('')
                }}
                onDelete={() => {
                  const setter = forceActive === 'pin' ? setForcePin : setForcePin2
                  setter((prev) => prev.slice(0, -1))
                  setPinError('')
                }}
              />
            </div>
          )}
          {pinError && <p className="mt-2 text-xs font-bold text-[#c0392b]">{pinError}</p>}
          <button type="button" onClick={confirmForcePin} className="btn-primary mt-4 h-12 w-full">
            确认修改并进入
          </button>
        </section>
      </PageShell>
    )
  }

  return (
    <PageShell>
      <TopBar title="家长中心" />

      <div className="mb-4">
        <TextbookPicker
          currentId={game.settings.textbookId ?? DEFAULT_TEXTBOOK_ID}
          currentStartUnit={game.settings.startUnit}
          onConfirm={(book, startUnit) => void handleSelectTextbook(book, startUnit)}
          busy={switching || textbookLoading}
          locked={isTextbookLocked}
        />
      </div>

      <section className="card mb-4 px-5 py-4">
        <h2 className="text-sm font-extrabold">学习概况</h2>
        <div className="mt-3 grid grid-cols-2 gap-2 text-center">
          <Stat label="学过的单词" value={`${Object.keys(game.wordProgress).length} / ${textbook.words.length}`} />
          <Stat label="今日待复习" value={`${stats.due}`} />
          <Stat
            label="累计正确率"
            value={stats.attempts ? `${Math.round((stats.correct / stats.attempts) * 100)}%` : '—'}
          />
          <Stat label="错词本" value={`${game.wrongBook.length}`} />
        </div>
        <p className="mt-2 text-[11px] text-[var(--color-ink-soft)]">
          累计作答 {stats.attempts} 次，答对 {stats.correct} 次，答错 {stats.incorrect} 次。
        </p>
      </section>

      <section className="card mb-4 px-5 py-4">
        <h2 className="text-sm font-extrabold">近 7 天学习曲线</h2>
        <WeeklyChart days={weekly} />
      </section>

      {stats.topWrong.length > 0 && (
        <section className="card mb-4 px-5 py-4">
          <h2 className="text-sm font-extrabold">高频错词</h2>
          <div className="mt-2 space-y-1.5">
            {stats.topWrong.map((item) => {
              const word = textbook.words.find((entry) => entry.id === item.id)
              if (!word) return null
              return (
                <div key={item.id} className="flex items-center justify-between text-sm">
                  <span className="font-bold">
                    {word.word}
                    <span className="ml-2 text-xs font-normal text-[var(--color-ink-soft)]">{word.meaning}</span>
                  </span>
                  <span className="flex items-center gap-2 text-xs text-[var(--color-ink-soft)]">
                    错 {item.count} 次
                    <button
                      type="button"
                      aria-label={`播放 ${word.word}`}
                      onClick={() => void speakWord(word.word, word.id, 0.85, word.audio)}
                      className="btn-soft h-7 w-7 rounded-full text-xs"
                    >
                      🔊
                    </button>
                  </span>
                </div>
              )
            })}
          </div>
        </section>
      )}

      <section className="card mb-4 px-5 py-4">
        <h2 className="text-sm font-extrabold">我的词表</h2>
        {game.customBooks.length === 0 ? (
          <p className="mt-2 text-xs text-[var(--color-ink-soft)]">还没有自定义词表，可在下方导入。</p>
        ) : (
          <div className="mt-2 space-y-2">
            {game.customBooks.map((book) => (
              <div key={book.id} className="flex items-center gap-2 rounded-2xl bg-white/70 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold">{book.name}</p>
                  <p className="text-[11px] text-[var(--color-ink-soft)]">{book.words.length} 个单词</p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/play/${book.id}`)}
                  disabled={book.words.length === 0}
                  className="btn-soft h-8 px-3 text-xs"
                >
                  练习
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`确定删除词表「${book.name}」？`)) game.removeCustomBook(book.id)
                  }}
                  className="h-8 rounded-xl px-2 text-xs font-bold text-[#c0392b]"
                >
                  删除
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card mb-4 px-5 py-4">
        <h2 className="text-sm font-extrabold">导入词表</h2>
        <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
          格式：word,meaning,phonetic（音标可选）。每行一个单词，支持 CSV 文件或直接粘贴。
        </p>
        <input
          value={bookName}
          onChange={(event) => setBookName(event.target.value)}
          placeholder="词表名称，如：四上 Unit 1"
          className="mt-3 h-10 w-full rounded-xl border border-white bg-white/85 px-3 text-sm outline-none focus:border-[var(--color-primary)]"
        />
        <textarea
          value={csvText}
          onChange={(event) => {
            setCsvText(event.target.value)
            setParsed(null)
          }}
          placeholder={'doctor,医生\nnurse,护士,/nɜːs/'}
          rows={5}
          className="mt-2 w-full rounded-xl border border-white bg-white/85 px-3 py-2 text-sm outline-none focus:border-[var(--color-primary)]"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="btn-soft h-9 cursor-pointer px-3 text-xs">
            选择 CSV 文件
            <input
              type="file"
              accept=".csv,text/csv,text/plain"
              className="hidden"
              onChange={(event) => void readFile(event.target.files?.[0])}
            />
          </label>
          <button type="button" onClick={parseInput} className="btn-soft h-9 px-3 text-xs">
            解析预览
          </button>
          {parsed && parsed.words.length > 0 && (
            <button type="button" onClick={saveBook} className="btn-primary h-9 px-4 text-xs">
              保存词表
            </button>
          )}
        </div>

        {parsed && (
          <div className="mt-3 rounded-xl bg-white/70 px-3 py-2 text-xs">
            <p className="font-bold">
              可导入 {parsed.words.length} 个词
              {parsed.duplicates.length > 0 && ` · 重复 ${parsed.duplicates.length} 个已跳过`}
              {parsed.errors.length > 0 && ` · 错误 ${parsed.errors.length} 行`}
            </p>
            <div className="mt-1 max-h-32 space-y-0.5 overflow-y-auto">
              {parsed.words.slice(0, 8).map((word) => (
                <p key={word.word} className="text-[var(--color-ink-soft)]">
                  {word.word} — {word.meaning}
                </p>
              ))}
              {parsed.words.length > 8 && <p className="text-[var(--color-ink-soft)]">…</p>}
              {parsed.errors.map((error) => (
                <p key={`${error.line}-${error.message}`} className="text-[#c0392b]">
                  第 {error.line} 行：{error.message}
                </p>
              ))}
            </div>
          </div>
        )}
        {importMessage && <p className="mt-2 text-xs font-bold text-[var(--color-primary-deep)]">{importMessage}</p>}
      </section>

      <section className="card mb-4 px-5 py-4">
        <h2 className="text-sm font-extrabold">学习顺序</h2>
        <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
          选择起始单元，学完后面的单元会自动轮回到第一单元。切换起始单元可在上面的教材面板里调整。
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {textbook.units.map((item) => (
            <button
              key={item.unit}
              type="button"
              onClick={() => game.updateSettings({ startUnit: item.unit })}
              className={`h-10 min-w-10 rounded-xl px-2 text-sm font-extrabold ${
                game.settings.startUnit === item.unit
                  ? 'bg-[var(--color-primary)] text-white'
                  : 'bg-white/80 text-[var(--color-ink-soft)]'
              }`}
            >
              U{item.unit}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs font-bold text-[var(--color-primary-deep)]">
          当前顺序：
          {orderedUnits(game.settings.startUnit, textbook.units.length)
            .map((unit) => `Unit ${unit}`)
            .join(' → ')}
        </p>
      </section>

      <section className="card mb-4 px-5 py-4">
        <h2 className="text-sm font-extrabold">账号</h2>
        <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
          学习记录按账号保存在服务器，换手机或平板登录同一个账号即可继续。
        </p>
        <p className="mt-2 text-sm font-bold">
          当前账号：{user.username}
          <span className="ml-2 rounded-full bg-[#fff3d6] px-2 py-0.5 text-[11px] font-bold text-[#a4711b]">
            {user.role === 'admin' ? '超级管理员' : '普通用户'}
          </span>
        </p>
        <p className="mt-1 text-xs font-bold">
          同步状态：
          {game.syncStatus === 'synced'
            ? '☁️ 已同步'
            : game.syncStatus === 'syncing'
              ? '⟳ 同步中…'
              : game.syncStatus === 'unauthorized'
                ? '🔒 登录已过期'
                : game.syncStatus === 'offline'
                  ? '⚠️ 离线（将重试）'
                  : '等待同步'}
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          {user.role === 'admin' && (
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="btn-primary h-10 px-4 text-sm"
            >
              用户管理
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={loggingOut}
            className="btn-soft h-10 px-4 text-sm"
          >
            {loggingOut ? '正在退出…' : '退出登录'}
          </button>
        </div>
      </section>

      <section className="card mb-4 px-5 py-4">
        <h2 className="text-sm font-extrabold">数据备份</h2>
        <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
          导出学习数据到本地文件保存；换机或误删时可导入恢复（导入会覆盖当前账号的现有数据，请先导出再导入）。
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleExport()}
            disabled={backupBusy}
            className="btn-soft h-10 px-4 text-sm"
          >
            导出备份
          </button>
          <label className={`btn-primary h-10 cursor-pointer px-4 text-sm ${backupBusy ? 'opacity-60' : ''}`}>
            {backupBusy ? '导入中…' : '导入备份'}
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(event) => void handleImportBackup(event.target.files?.[0])}
            />
          </label>
        </div>
        {backupMessage && (
          <p className="mt-2 text-xs font-bold text-[var(--color-primary-deep)]">{backupMessage}</p>
        )}
      </section>

      <section className="card mb-4 px-5 py-4">
        <h2 className="text-sm font-extrabold">设置</h2>
        <label className="mt-3 flex items-center justify-between text-sm">
          <span>游戏音效</span>
          <input
            type="checkbox"
            checked={game.settings.sound}
            onChange={(event) => game.updateSettings({ sound: event.target.checked })}
            className="h-5 w-5 accent-[var(--color-primary)]"
          />
        </label>
        <label className="mt-3 flex items-center justify-between text-sm">
          <span>单词发音自动播报</span>
          <input
            type="checkbox"
            checked={game.settings.autoSpeak}
            onChange={(event) => game.updateSettings({ autoSpeak: event.target.checked })}
            className="h-5 w-5 accent-[var(--color-primary)]"
          />
        </label>
        <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
          关闭后进入听音题和答对时不会自动发音，需要点击「🔊 听发音」。
        </p>
        <div className="mt-3 flex items-center gap-2">
          <input
            value={newPin}
            onChange={(event) => setNewPin(event.target.value.replace(/\D/g, '').slice(0, 6))}
            readOnly={virtualKeyboard}
            inputMode="numeric"
            placeholder="新密码（4-6 位数字）"
            className="h-10 flex-1 rounded-xl border border-white bg-white/85 px-3 text-sm outline-none focus:border-[var(--color-primary)]"
          />
          <button
            type="button"
            onClick={() => {
              if (newPin.length >= 4) {
                game.updateSettings({ pin: newPin })
                setNewPin('')
                window.alert('家长密码已更新')
              } else {
                window.alert('密码至少 4 位数字')
              }
            }}
            className="btn-soft h-10 px-3 text-xs"
          >
            修改密码
          </button>
        </div>
        {virtualKeyboard && (
          <div className="mt-2 max-w-sm">
            <LandscapeKeyboard
              layout="numeric"
              onKey={(key) => setNewPin((prev) => (prev.length >= 6 ? prev : prev + key))}
              onDelete={() => setNewPin((prev) => prev.slice(0, -1))}
            />
          </div>
        )}
        <div className="mt-4 rounded-xl border border-[#f3c6c6] px-3 py-3">
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="h-10 w-full text-xs font-bold text-[#c0392b]"
            >
              清除全部学习数据
            </button>
          ) : (
            <>
              <p className="text-xs font-bold text-[#c0392b]">确定要清零全部学习数据吗？</p>
              <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
                关卡进度、金币、错词本、自定义词表和设置都会恢复初始状态，无法撤销。
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="btn-soft h-9 flex-1 text-xs"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="h-9 flex-1 rounded-xl bg-[#c0392b] text-xs font-bold text-white"
                >
                  确认清零
                </button>
              </div>
            </>
          )}
        </div>
      </section>
    </PageShell>
  )
}

function WeeklyChart({ days }: { days: { label: string; count: number }[] }) {
  const max = Math.max(1, ...days.map((day) => day.count))
  const width = 300
  const height = 120
  const pad = 24
  const barAreaW = width - pad * 2
  const barW = barAreaW / days.length
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="mt-2 w-full"
      role="img"
      aria-label="近 7 天学习曲线"
    >
      {days.map((day, index) => {
        const barH = (day.count / max) * (height - pad - 8)
        const x = pad + index * barW + barW * 0.2
        const y = height - pad - barH
        return (
          <g key={day.label}>
            <rect
              x={x}
              y={y}
              width={barW * 0.6}
              height={barH}
              rx={4}
              fill={day.count > 0 ? 'var(--color-primary)' : '#e5e7eb'}
            />
            <text
              x={x + barW * 0.3}
              y={height - pad + 14}
              textAnchor="middle"
              className="fill-[var(--color-ink-soft)]"
              fontSize="9"
            >
              {day.label}
            </text>
            {day.count > 0 && (
              <text
                x={x + barW * 0.3}
                y={y - 3}
                textAnchor="middle"
                className="fill-[var(--color-ink-soft)]"
                fontSize="9"
              >
                {day.count}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white/70 px-2 py-3">
      <p className="text-lg font-extrabold">{value}</p>
      <p className="text-[11px] text-[var(--color-ink-soft)]">{label}</p>
    </div>
  )
}
