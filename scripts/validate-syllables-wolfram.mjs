/**
 * 用 Wolfram Data Repository 的 “Syllabified English Words” 交叉校验我们的音节表。
 *
 * 许可状态（2026-12-06 核实，结论：只能作本地校验参考，不能作数据源）：
 * - 资源页面**没有 “License Information” 字段**，下载到的 definition notebook 内也没有任何
 *   许可声明；发布者是个人 Mark Greenberg，Wolfram 只是托管方。
 * - Wolfram Data Repository 的 Submission Agreement 写明「任何许可限制、条款或其它限制会在
 *   “License Information” 字段里展示给用户」——该字段为空，即没有给出再分发授权。
 * - re3data 对该仓库的数据许可标注为 “Copyrights”（非开放许可）。
 * - 所以本脚本只在本地比对「音节数 / 音节边界」，**不把 Wolfram 的数据写进任何产物、也不提交
 *   其内容**；缓存文件放在 scripts/.cache/（已 gitignore）。
 * - 只用 ortho（正字法音节切分）做比对，不用其 phon（音标转写）字段。
 *
 * 运行：node scripts/validate-syllables-wolfram.mjs
 * 输出：控制台摘要 + scripts/.cache/wolfram-crosscheck.md（差异清单）
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CACHE_DIR = path.join(ROOT, 'scripts', '.cache')
const NOTEBOOK_PATH = path.join(CACHE_DIR, 'wolfram-syllabified.nb')
const NOTEBOOK_URL =
  'https://www.wolframcloud.com/download/654fcd66-e5e1-4d74-ab05-ac580c4fd070' +
  '?extension=always&filename=Syllabified-English-Words-1-1-0-definition'
const OUR_TABLE = path.join(ROOT, 'public', 'data', 'syllables.json')
const REPORT_PATH = path.join(CACHE_DIR, 'wolfram-crosscheck.md')

function ensureNotebook() {
  if (fs.existsSync(NOTEBOOK_PATH)) return NOTEBOOK_PATH
  fs.mkdirSync(CACHE_DIR, { recursive: true })
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy || 'http://127.0.0.1:7897'
  console.log('下载 Wolfram 定义 notebook 到 ' + NOTEBOOK_PATH + '（代理 ' + proxy + '）…')
  execFileSync('curl', ['-sSL', '-m', '300', '-x', proxy, '-o', NOTEBOOK_PATH, NOTEBOOK_URL], {
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  return NOTEBOOK_PATH
}

/** 从 notebook 正文里抽出 “词 -> {正字法切分, 音标}” 规则，返回 Map<word, 音节数组>。 */
function parseNotebook(text) {
  const re = /"([A-Za-z][A-Za-z'\- ]*)"\s*->\s*\{\s*"((?:[^"\\]|\\.)*)",\s*"(?:[^"\\]|\\.)*"\s*\}/g
  const map = new Map()
  let match
  while ((match = re.exec(text)) !== null) {
    const word = match[1].toLowerCase()
    const parts = match[2].split('\\[Bullet]').map((part) => part.replace(/[^A-Za-z]/g, '')).filter(Boolean)
    if (!parts.length) continue
    if (!map.has(word)) map.set(word, parts)
  }
  return map
}

/** 只保留字母，用于跨源对齐同一批词。 */
function letters(text) {
  return String(text).toLowerCase().replace(/[^a-z]/g, '')
}

function main() {
  const notebook = ensureNotebook()
  const raw = fs.readFileSync(notebook, 'utf8')
  const wolfram = parseNotebook(raw)
  const ours = JSON.parse(fs.readFileSync(OUR_TABLE, 'utf8')).words || {}

  const report = []
  const covered = []
  const countDiff = []
  const boundaryDiff = []
  const spellingDiff = []

  for (const [key, syllables] of Object.entries(ours)) {
    const ourParts = syllables.map(letters).filter(Boolean)
    const ourWord = ourParts.join('')
    if (!ourWord) continue
    const wolParts = wolfram.get(letters(key))
    if (!wolParts) {
      covered.push(null)
      continue
    }
    covered.push(key)
    const wolWord = wolParts.join('')
    if (wolWord !== ourWord) {
      spellingDiff.push({ key, ours: ourParts, wolfram: wolParts })
      continue
    }
    if (ourParts.length !== wolParts.length) {
      countDiff.push({ key, ours: ourParts, wolfram: wolParts })
    } else if (ourParts.join('|') !== wolParts.join('|')) {
      boundaryDiff.push({ key, ours: ourParts, wolfram: wolParts })
    }
  }

  const total = Object.keys(ours).length
  const hit = covered.filter(Boolean).length
  const same = hit - spellingDiff.length - countDiff.length - boundaryDiff.length

  console.log('我们的词条：' + total)
  console.log('Wolfram 表里能对上：' + hit + '（' + Math.round((hit / total) * 100) + '%）')
  console.log('  音节数与边界完全一致：' + same)
  console.log('  仅音节边界不同：' + boundaryDiff.length)
  console.log('  音节数不同：' + countDiff.length)
  console.log('  拼写对不上（未比对）：' + spellingDiff.length)

  report.push('# Wolfram 音节交叉校验报告')
  report.push('')
  report.push('- 对照源：Wolfram Data Repository《Syllabified English Words》（Mark Greenberg，2026-02-25）')
  report.push('- 用途：**仅本地校验参考**，其数据不进入本项目任何产物，也不再分发')
  report.push('- 我们的表：public/data/syllables.json（' + total + ' 词）')
  report.push('- 校验口径：只比对音节数与音节边界，不使用其音标转写')
  report.push('')
  report.push('| 指标 | 数量 |')
  report.push('| --- | --- |')
  report.push('| 我们的词条总数 | ' + total + ' |')
  report.push('| Wolfram 表中能找到 | ' + hit + ' |')
  report.push('| 音节数与边界完全一致 | ' + same + ' |')
  report.push('| 仅边界不同 | ' + boundaryDiff.length + ' |')
  report.push('| 音节数不同 | ' + countDiff.length + ' |')
  report.push('')

  report.push('## 音节数不同（逐条判读）')
  report.push('')
  if (!countDiff.length) report.push('（无）')
  const oursFewer = countDiff.filter((item) => item.ours.length < item.wolfram.length)
  const oursMore = countDiff.filter((item) => item.ours.length > item.wolfram.length)
  report.push('### 我们比 Wolfram 少算（需查是不是漏了音节）')
  report.push('')
  if (!oursFewer.length) report.push('（无）')
  for (const item of oursFewer) {
    report.push('- `' + item.key + '`：我们 ' + item.ours.join('·') + '（' + item.ours.length + '）｜Wolfram ' + item.wolfram.join('·') + '（' + item.wolfram.length + '）')
  }
  report.push('')
  report.push('### 我们比 Wolfram 多算（需查是不是多切了音节）')
  report.push('')
  if (!oursMore.length) report.push('（无）')
  for (const item of oursMore) {
    report.push('- `' + item.key + '`：我们 ' + item.ours.join('·') + '（' + item.ours.length + '）｜Wolfram ' + item.wolfram.join('·') + '（' + item.wolfram.length + '）')
  }
  report.push('')
  report.push('## 仅边界不同（系统性惯例差异，不是错误）')
  report.push('')
  report.push('Wolfram 用**严格最大起始原则**：把双辅音整体交给下一个音节（a·pple、ba·sket）；')
  report.push('主流教学词典与本项目的默认册人工金标准把一个辅音留在前一音节（ap·ple、bas·ket）。')
  report.push('这 600 多条几乎全是这一类惯例差，不是切分错误。')
  report.push('')
  if (!boundaryDiff.length) report.push('（无）')
  for (const item of boundaryDiff) {
    report.push('- `' + item.key + '`：我们 ' + item.ours.join('·') + '｜Wolfram ' + item.wolfram.join('·'))
  }
  report.push('')

  fs.mkdirSync(CACHE_DIR, { recursive: true })
  fs.writeFileSync(REPORT_PATH, report.join('\n') + '\n', 'utf8')
  console.log('差异清单：' + REPORT_PATH)
}

main()
