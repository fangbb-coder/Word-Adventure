import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  DEFAULT_VISION_PROMPT,
  QC_SCHEMA_VERSION,
  listImageFiles,
  makeFileEntry,
  manifestHash,
  portablePath,
  readJsonl,
  resultKey,
  sha256Text,
} from './qc-common.mjs'

/** 从当前 JSONL 断点构建报告；只采用路径、内容哈希和 promptHash 均匹配的记录。 */
export function buildQcReport(options = {}) {
  const dir = options.dir || 'public/assets/words-gen'
  const dataDir = options.dataDir || 'data'
  const prompt = options.prompt || DEFAULT_VISION_PROMPT
  const promptHash = sha256Text(prompt)
  const runId = options.runId || randomUUID()
  const entries = listImageFiles(dir).map((abs) => ({ abs, ...makeFileEntry(abs) }))
  const latest = new Map()
  const shardFiles = []

  for (const file of fs.existsSync(dataDir) ? fs.readdirSync(dataDir) : []) {
    if (!/^qc-shard-\d+\.jsonl$/.test(file)) continue
    shardFiles.push(file)
    const records = readJsonl(path.join(dataDir, file))
    for (const record of records) {
      if (record.schemaVersion !== QC_SCHEMA_VERSION) continue
      if (record.status !== 'clean' && record.status !== 'text') continue
      if (!record.file || !record.hash || record.promptHash !== promptHash) continue
      const key = resultKey(record.file, record.hash, promptHash)
      const previous = latest.get(key)
      if (!previous || String(record.judgedAt || '') >= String(previous.judgedAt || '')) {
        latest.set(key, record)
      }
    }
  }

  const results = entries.map((entry) => {
    const record = latest.get(resultKey(entry.file, entry.hash, promptHash))
    if (record) return record
    return { file: entry.file, hash: entry.hash, status: 'unresolved', error: 'no matching clean/text record' }
  })
  const checked = results.filter((item) => item.status === 'clean' || item.status === 'text').length
  const failed = entries.length - checked
  const hits = results
    .filter((item) => item.status === 'text')
    .map((item) => ({ file: item.file, hash: item.hash, text: item.text || '' }))
  const runIds = [...new Set(results.map((item) => item.runId).filter(Boolean))]
  return {
    schemaVersion: QC_SCHEMA_VERSION,
    runId,
    generatedAt: new Date().toISOString(),
    dir: portablePath(dir),
    engine: 'connector__matrix__describe_images',
    promptHash,
    inputHash: manifestHash(entries),
    total: entries.length,
    checked,
    failed,
    missing: failed,
    complete: failed === 0,
    shards: shardFiles.length,
    sourceRunIds: runIds,
    hits,
    unresolved: results
      .filter((item) => item.status === 'unresolved')
      .map((item) => ({ file: item.file, error: item.error })),
    results,
  }
}
