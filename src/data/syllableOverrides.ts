/**
 * 单词级人工校验覆盖表：键=单词（小写），值=音节数组。
 *
 * 用途：修正引擎在少数词上的系统性偏差。这些条目都经过「cmudict 音节数 + 主流教学词典
 * 标注 + 与 Wolfram《Syllabified English Words》交叉校验」三方确认后才写入。
 *
 * 优先级（scripts/build-syllables.mjs 合并时）：
 *   1. 默认册 110 条人工层 src/data/syllables.ts（按词条 id，最高）
 *   2. 本表（单词级）
 *   3. cmudict 驱动的引擎结果
 *
 * 校验源的使用边界：Wolfram 数据集的许可未证实（资源页无 License Information 字段），
 * 因此只作**本地校验参考**，其内容不进入本表以外的任何产物，也不再分发。
 */
export const WORD_SYLLABLE_OVERRIDES: Record<string, string[]> = {
  // 复数 -s 前的卷舌元音自成音节，否则会被并进前一个音节
  flowers: ['flow', 'ers'],
  towers: ['tow', 'ers'],
  // 弱读卷舌元音在 -ful 前自成音节
  powerful: ['pow', 'er', 'ful'],
  // 卷舌元音夹在两个元音之间时并入后一个音节
  every: ['ev', 'ery'],
  // 词首弱读 schwa 不单独成音节
  towards: ['towards'],
  // 兜底切分把 ea 当成两个元音
  spaceman: ['space', 'man'],
  // fire 家族的边界修正（音节数不变，只是切点更自然）
  firework: ['fire', 'work'],
  fireworks: ['fire', 'works'],
  firewood: ['fire', 'wood'],
  fireman: ['fire', 'man'],
}
