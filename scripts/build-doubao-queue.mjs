import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'

const ROOT = process.cwd()
const SRC = 'D:/程序/07-ai-poc/Textbooks_download/教学资料/英语单词素材包/words.jsonl'
const DEFAULT_BOOK = 'be6e00c8-0068-8453-927f-646f6f753a5a'
const OUT = join(ROOT, 'public/assets/words-gen')
const LEGACY = join(ROOT, 'public/assets/words')

const NT = 'A picture with absolutely no writing: no letters, no words, no numbers, no caption, no label, no signature, no watermark, no typography of any kind.'
const TAIL = '. Cute flat-vector cartoon, soft rounded shapes, bright cheerful colours, plain white background, single centred subject, friendly and safe for kids. ' + NT

const canonical = (h) => h.toLowerCase().replace(/[^a-z]/g, '')
const slug = (w) => String(w).trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '')

const scenes = JSON.parse(readFileSync(join(ROOT, 'data/word-scenes.json'), 'utf8'))
const raw = readFileSync(SRC, 'utf8')
const map = new Map()
for (const line of raw.split(/\r?\n/)) {
  if (!line.trim()) continue
  let e; try { e = JSON.parse(line) } catch { continue }
  const head = typeof e['英文'] === 'string' ? e['英文'].trim() : ''
  if (!head) continue
  const key = canonical(head)
  if (!key || map.has(key)) continue
  map.set(key, { key, head, count: 0, meaning: String(e['中文释义'] || ''), scene: scenes[key] || '' })
}
for (const line of raw.split(/\r?\n/)) {
  if (!line.trim()) continue
  let e; try { e = JSON.parse(line) } catch { continue }
  const head = typeof e['英文'] === 'string' ? e['英文'].trim() : ''
  if (!head) continue
  const it = map.get(canonical(head)); if (it) it.count += 1
}
const book = JSON.parse(readFileSync(join(ROOT, 'public/data/textbooks', DEFAULT_BOOK + '.json'), 'utf8'))
const inDefault = new Set((book.words || []).map(w => canonical(w.word)))
for (const it of map.values()) it.inDefault = inDefault.has(it.key)

const list = [...map.values()].sort((a, b) => {
  if (a.inDefault !== b.inDefault) return a.inDefault ? -1 : 1
  if (a.count !== b.count) return b.count - a.count
  return a.key < b.key ? -1 : 1
})

const has = (it) => existsSync(join(OUT, it.key + '.webp')) || (slug(it.head) && existsSync(join(LEGACY, slug(it.head) + '.webp')))
const pending = list.filter(it => !has(it))

const promptOf = (it) => it.scene
  ? NT + " A children's picture-book illustration of a scene: " + it.scene + TAIL
  : NT + " A children's picture-book illustration of a " + it.head + '. Cute flat-vector cartoon, soft rounded shapes, bright cheerful colours, plain white background, single centred subject, friendly and safe for kids. ' + NT

const prompts = {}
const order = []
for (const it of pending) { prompts[it.key] = promptOf(it); order.push(it.key) }
mkdirSync(join(ROOT, 'data'), { recursive: true })
writeFileSync(join(ROOT, 'data/doubao-prompts.json'), JSON.stringify(prompts), 'utf8')
writeFileSync(join(ROOT, 'data/doubao-queue.txt'), order.join('\n'), 'utf8')
console.log('总词头', list.length, '待生成', pending.length, '已有图', list.length - pending.length)
console.log('前 12 个:', order.slice(0, 12).join(', '))