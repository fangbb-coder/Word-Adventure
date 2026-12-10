import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { PageShell, TopBar } from '../components/Common'
import LandscapeKeyboard from '../components/LandscapeKeyboard'
import SyllableWord from '../components/SyllableWord'
import TextbookPicker from '../components/TextbookPicker'
import { DEFAULT_TEXTBOOK_ID } from '../data/textbooks'
import { logout } from '../services/auth'
import { PIN_FORMAT_ERROR, PIN_LENGTH, isParentPinSet, isValidNewPin } from '../services/parentPin'
import { speakWord } from '../services/speech'
import {
  SCHEMA_VERSION,
  clearStorageUser,
  loadData,
  markLocalClean,
  readLocalSyncMeta,
  sanitizeImportedData,
  saveData,
  todayString,
} from '../services/storage'
import { countReviewTargets } from '../services/review'
import { cancelPush, fetchRemote, importRemote } from '../services/sync'
import { useGame } from '../store/gameStore'
import { useTextbook } from '../store/textbookStore'
import { orderedUnits } from '../utils/course'
import { useEffectiveOrientation } from '../utils/orientation'
import { parseWordCsv, type CsvParseResult } from '../utils/csv'
import { toLocalDateKey } from '../utils/date'

/** 应用版本号，写进备份文件便于日后判断备份来自哪一版 */
const APP_VERSION = '1.0.0'
import type { GameData, SessionUser, TextbookMeta } from '../types'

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
  // 密码门上的说明性提示（如导入备份后密码被重置）
  const [pinNotice, setPinNotice] = useState('')
  // 首次同步完成前不确定服务端保存的密码状态，此时先不显示密码门，
  // 免得拿本地旧值误判成「未设置」，覆盖掉家长已经设好的密码
  const hydrated = useGame((state) => state.hydrated)

  const [bookName, setBookName] = useState('')
  const [csvText, setCsvText] = useState('')
  const [parsed, setParsed] = useState<CsvParseResult | null>(null)
  const [importMessage, setImportMessage] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmReset, setConfirmReset] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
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
    // 统计口径限定在当前教材：自定义词表的进度不进分子，避免比例超过分母
    const textbookIds = new Set(textbook.words.map((word) => word.id))
    const progressList = Object.values(game.wordProgress)
    const inTextbook = progressList.filter((item) => textbookIds.has(item.wordId))
    const correct = inTextbook.reduce((sum, item) => sum + item.correctCount, 0)
    const incorrect = inTextbook.reduce((sum, item) => sum + item.incorrectCount, 0)
    const attempts = correct + incorrect
    // 与首页、闯关计划同一口径：艾宾浩斯到期 + 曾经答错过
    const due = countReviewTargets(textbook.words, game.wordProgress)
    const topWrong = inTextbook
      .filter((item) => item.incorrectCount > 0)
      .sort((a, b) => b.incorrectCount - a.incorrectCount)
      .slice(0, 10)
      .map((item) => ({ id: item.wordId, count: item.incorrectCount }))
    return {
      correct,
      incorrect,
      attempts,
      due,
      topWrong,
      learnedInTextbook: inTextbook.length,
      learnedCustom: progressList.length - inTextbook.length,
      wrongInTextbook: game.wrongBook.filter((id) => textbookIds.has(id)).length,
    }
  }, [game.wordProgress, game.wrongBook, textbook.words])

  /**
   * 近 7 天的日期基准：进入页面时取一次。
   * 不在渲染期间读系统时间，避免同一次渲染里出现两个不同���今天」。
   */
  const [weekDays] = useState(() => {
    const today = new Date()
    const list: { str: string; label: string }[] = []
    for (let i = 6; i >= 0; i--) {
      const date = new Date(today)
      date.setDate(today.getDate() - i)
      list.push({ str: todayString(date), label: `${date.getMonth() + 1}/${date.getDate()}` })
    }
    return list
  })

  /** 近 7 天每天练习过的单词数，用于学习曲线柱状图 */
  /**
   * 近 7 天每天练习过的单词数。
   * 现有数据只保存每词最后一次练习时间，无法还原一天多次或跨多天的真实次数；
   * 这里只保证口径正确（当前教材），不把它当成真实学习时长。
   */
  const weekly = useMemo(() => {
    const textbookIds = new Set(textbook.words.map((word) => word.id))
    const progressList = Object.values(game.wordProgress).filter((item) =>
      textbookIds.has(item.wordId),
    )
    return weekDays.map((day) => ({
      date: day.str,
      label: day.label,
      count: progressList.filter(
        (item) => item.lastPracticedAt && toLocalDateKey(item.lastPracticedAt) === day.str,
      ).length,
    }))
  }, [game.wordProgress, textbook.words, weekDays])

  /** 用已设置的密码进入家长中心 */
  function tryUnlock() {
    if (pin && pin === game.settings.pin) {
      setUnlocked(true)
      setPinError('')
      setPinNotice('')
      return
    }
    setPinError('密码不正确，请重试')
  }

  /** 首次设置家长密码：4 位数字，设置完直接进入家长中心 */
  function confirmSetPin() {
    if (!isValidNewPin(pin)) {
      setPinError(PIN_FORMAT_ERROR)
      return
    }
    // 写上标记位：1234 也能当正常密码用，不会再被当成「未设置」
    game.updateSettings({ pin, parentPinSet: true })
    setPin('')
    setPinError('')
    setPinNotice('')
    setUnlocked(true)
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

  /** 导出当前账号的学习数据为 JSON 备份文件（不含家长中心密码） */
  async function handleExport() {
    setBackupMessage('')
    // 优先导出服务器上的最新数据；离线时回退到本地缓存
    const remote = await fetchRemote()
    // 只有明确拿到服务器数据才算「服务器最新」，其余一律用本地缓存
    const source = remote.status === 'ok' ? '服务器最新' : '本地缓存'
    const raw = remote.status === 'ok' ? (remote.data as GameData) : loadData()
    // 家长中心密码不随备份导出：备份文件落到别人手里也不该能进家长中心
    const data: GameData = {
      ...raw,
      settings: { ...raw.settings, pin: '', parentPinSet: false },
    }
    const stamp = todayString()
    download(
      `foxwords-backup-${user.username}-${stamp}.json`,
      JSON.stringify(
        {
          schemaVersion: SCHEMA_VERSION,
          appVersion: APP_VERSION,
          username: user.username,
          exportedAt: new Date().toISOString(),
          source,
          note: '本备份不含家长中心密码，导入后需要重新设置',
          data,
        },
        null,
        2,
      ),
    )
    setBackupMessage(`备份已导出（来源：${source}，不含家长中心密码），请妥善保存该文件`)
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
      // 导入会整份覆盖当前账号的数据，先把来源与影响讲清楚再动手
      const summary = [
        '确认导入这份备份？',
        `备份账号：${parsed?.username ?? '未知'}`,
        `导出时间：${parsed?.exportedAt ?? '未知'}`,
        '导入后会覆盖当前账号的学习数据，并重置家长中心密码。',
      ].join('\n')
      if (!window.confirm(summary)) {
        setBackupMessage('已取消导入')
        return
      }
      // 上传前生成唯一一份待恢复数据：服务器与本地使用同一份。
      // 家长密码在这里就被清掉，不会随备份进入服务器；固定教材账号按服务端同一规则纠正。
      const restored = sanitizeImportedData(data, user.username)
      cancelPush()
      const seqBeforeImport = readLocalSyncMeta().seq
      const result = await importRemote(restored)
      if (result === 'ok') {
        // 备份里的 updatedAt 一般比本地旧：走 pullFromServer 会被判成「本地更新」，
        // 再把本地数据推回服务器，把刚导入的备份覆盖掉。这里直接以导入的数据为准。
        cancelPush()
        saveData(restored)
        // 服务器现在就是这份数据：仅当导入期间没有新的本地修改时才标记为已同步
        markLocalClean(seqBeforeImport)
        useGame.setState({ ...restored, syncStatus: 'synced' })
        // 教材与起始单元跟着备份一起恢复：重新加载对应词库，进度才对得上
        const target = restored.settings.textbookId ?? DEFAULT_TEXTBOOK_ID
        const targetResult = await useTextbook.getState().selectTextbook(target)
        if (targetResult === 'error') {
          await useTextbook.getState().selectTextbook(DEFAULT_TEXTBOOK_ID)
          setBackupMessage('备份已导入，但备份里的教材已不存在，已回退到默认教材')
        } else {
          setBackupMessage('备份已导入，学习数据与教材设置已恢复')
        }
        // 密码被重置，家长中心重新上锁：家长要重新设一个密码才能继续
        setUnlocked(false)
        setPin('')
        setPinNotice('备份已导入，学习数据与教材设置已恢复；家长中心密码已重置，请重新设置')
        // 导入会推进服务器版本，刷新乐观锁基线，下一次写入才不会撞 409
        await fetchRemote()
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
  async function handleReset() {
    game.reset()
    setConfirmReset(false)
    // 清零会把教材设置恢复成默认：词库必须一起切回默认册，
    // 否则设置说默认教材、页面却还在用旧教材的词和关卡。
    await useTextbook.getState().selectTextbook(DEFAULT_TEXTBOOK_ID)
    navigate('/', { replace: true })
  }

  /**
   * 确认切换教材：先加载词库，成功后再一次性写入设置并清空旧教材进度。
   * 加载失败时词库与设置都保持旧的一组，不会出现「设置已换、词库还是旧的」。
   */
  async function handleSelectTextbook(book: TextbookMeta, startUnit: number) {
    if (switching) return
    setSwitching(true)
    try {
      // 先记下切换前的教材：进度按词条 id 记录，换教材后旧 id 的进度不再适用
      const previousId = useTextbook.getState().textbook.id
      const result = await selectTextbook(book.id)
      if (result === 'stale') return
      const current = useTextbook.getState()
      if (result === 'error' || current.textbook.id !== book.id) {
        window.alert('教材加载失败，请检查网络后重试')
        return
      }
      if (previousId !== book.id) {
        // 设置与进度清空在同一次本地修改里落盘，避免中间态被同步出去
        game.switchTextbook(book.id, startUnit)
      } else {
        game.updateSettings({ startUnit })
      }
      window.alert('已切换到：' + book.version + '\n从 Unit ' + startUnit + ' 开始学习')
    } finally {
      setSwitching(false)
    }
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

  // 首次同步还没完成时不知道服务端密码状态，先等同步，别让人误设密码
  if (!hydrated) {
    return (
      <PageShell>
        <TopBar title="家长中心" />
        <section className="card px-6 py-8 text-center">
          <div className="text-4xl">⏳</div>
          <h2 className="mt-2 text-lg font-extrabold">正在同步账号数据…</h2>
          <p className="mt-1 text-xs text-[var(--color-ink-soft)]">同步完成后才能查看家长中心设置。</p>
        </section>
      </PageShell>
    )
  }

  if (!unlocked) {
    // 没设置过密码（新账号，或旧版本遗留的默认密码 1234）：先设置再进家长中心
    const setupMode = !isParentPinSet(game.settings.pin, game.settings.parentPinSet)
    // 历史密码可能是 5-6 位，解锁时仍要能输入；新设的密码只收 4 位
    const maxLength = setupMode ? PIN_LENGTH : 6
    return (
      <PageShell>
        <TopBar title="家长中心" />
        <section className="card px-6 py-8 text-center">
          <div className="text-4xl">{setupMode ? '🔐' : '🔒'}</div>
          <h2 className="mt-2 text-lg font-extrabold">
            {setupMode ? '请设置家长中心密码' : '请输入家长密码'}
          </h2>
          <p className="mt-1 text-xs text-[var(--color-ink-soft)]">
            {setupMode
              ? '设置 4 位数字密码，用于保护教材与学习设置，请牢记。'
              : '输入家长密码后才能进入家长中心，教材选择等设置同样需要密码。'}
          </p>
          {pinNotice && (
            <p className="mt-3 rounded-xl bg-[#eef1ff] px-3 py-2 text-xs font-bold text-[var(--color-primary-deep)]">
              {pinNotice}
            </p>
          )}
          <input
            value={pin}
            onChange={(event) => {
              setPin(event.target.value.replace(/\D/g, '').slice(0, maxLength))
              setPinError('')
            }}
            readOnly={virtualKeyboard}
            inputMode="numeric"
            type="password"
            maxLength={maxLength}
            placeholder={setupMode ? '请输入4个数字' : '····'}
            className="mt-4 h-12 w-40 rounded-2xl border-2 border-white bg-white/90 text-center text-xl font-extrabold tracking-[0.4em] outline-none focus:border-[var(--color-primary)]"
          />
          {virtualKeyboard && (
            <div className="mx-auto mt-2 max-w-sm">
              <LandscapeKeyboard
                layout="numeric"
                onKey={(key) => {
                  setPin((prev) => (prev.length >= maxLength ? prev : prev + key))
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
          <button
            type="button"
            onClick={setupMode ? confirmSetPin : tryUnlock}
            className="btn-primary mt-4 h-12 w-full"
          >
            {setupMode ? '设置密码并进入家长中心' : '进入家长中心'}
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
          <Stat label="学过的单词" value={`${stats.learnedInTextbook} / ${textbook.words.length}`} />
          <Stat label="今日待复习" value={`${stats.due}`} />
          <Stat
            label="累计正确率"
            value={stats.attempts ? `${Math.round((stats.correct / stats.attempts) * 100)}%` : '—'}
          />
          <Stat label="错词本" value={`${stats.wrongInTextbook}`} />
        </div>
        <p className="mt-2 text-[11px] text-[var(--color-ink-soft)]">
          以上只统计当前教材：累计作答 {stats.attempts} 次，答对 {stats.correct} 次，答错 {stats.incorrect} 次。
          {stats.learnedCustom > 0 && `自定义词表另学过 ${stats.learnedCustom} 个单词。`}
        </p>
      </section>

      <section className="card mb-4 px-5 py-4">
        <h2 className="text-sm font-extrabold">近 7 天学习曲线</h2>
        <WeeklyChart days={weekly} />
        <p className="mt-1 text-[11px] text-[var(--color-ink-soft)]">
          按每个单词最后一次练习的日期统计，只含当前教材；同一天多次练习不重复计数。
        </p>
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
                    <SyllableWord id={word.id} word={word.word} />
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
                  <SyllableWord id={word.word} word={word.word} /> — {word.meaning}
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
        <p className="mt-3 text-xs font-bold text-[var(--color-ink-soft)]">家长中心密码（4 位数字）</p>
        <div className="mt-2 flex items-center gap-2">
          <input
            value={newPin}
            onChange={(event) => setNewPin(event.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))}
            readOnly={virtualKeyboard}
            inputMode="numeric"
            maxLength={PIN_LENGTH}
            placeholder="请输入4个数字"
            className="h-10 flex-1 rounded-xl border border-white bg-white/85 px-3 text-sm outline-none focus:border-[var(--color-primary)]"
          />
          <button
            type="button"
            onClick={() => {
              if (!isValidNewPin(newPin)) {
                window.alert(PIN_FORMAT_ERROR)
                return
              }
              // 新旧密码一样就没必要写一次
              if (newPin === game.settings.pin) {
                window.alert('密码相同，没有修改')
                return
              }
              game.updateSettings({ pin: newPin, parentPinSet: true })
              setNewPin('')
              window.alert('家长密码已更新')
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
              onKey={(key) => setNewPin((prev) => (prev.length >= PIN_LENGTH ? prev : prev + key))}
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
                  onClick={() => void handleReset()}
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
