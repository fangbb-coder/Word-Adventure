import { describe, expect, it } from 'vitest'
import { parseWordCsv } from './csv'

describe('parseWordCsv', () => {
  it('解析标准词表并跳过表头', () => {
    const result = parseWordCsv('word,meaning,phonetic\ndoctor,医生,/ˈdɒktə(r)/\nnurse,护士')
    expect(result.words).toHaveLength(2)
    expect(result.words[0]).toEqual({ word: 'doctor', meaning: '医生', phonetic: '/ˈdɒktə(r)/' })
    expect(result.words[1].phonetic).toBeUndefined()
    expect(result.errors).toHaveLength(0)
  })

  it('支持制表符与双引号', () => {
    const result = parseWordCsv('"look after"\t"照顾"')
    expect(result.words[0]).toEqual({ word: 'look after', meaning: '照顾', phonetic: undefined })
  })

  it('缺少释义时报错并给出行号', () => {
    const result = parseWordCsv('doctor,医生\nnurse')
    expect(result.words).toHaveLength(1)
    expect(result.errors[0]).toEqual({ line: 2, message: '缺少中文释义：nurse' })
  })

  it('重复单词只保留第一条', () => {
    const result = parseWordCsv('doctor,医生\nDoctor,大夫')
    expect(result.words).toHaveLength(1)
    expect(result.duplicates).toEqual(['Doctor'])
  })

  it('非法单词格式被拒绝', () => {
    const result = parseWordCsv('doc tor!,医生')
    expect(result.words).toHaveLength(0)
    expect(result.errors[0].message).toContain('单词格式不正确')
  })

  it('空文本返回空结果', () => {
    const result = parseWordCsv('   \n\n')
    expect(result.words).toHaveLength(0)
    expect(result.errors).toHaveLength(0)
  })

  it('带 UTF-8 BOM 的文件（Excel 导出）能正常解析', () => {
    const result = parseWordCsv('\uFEFFword,meaning\ndoctor,医生\nnurse,护士')
    expect(result.words).toHaveLength(2)
    expect(result.errors).toHaveLength(0)
  })

  it('分号分隔的词表能正常解析（表头与解析器口径一致）', () => {
    const result = parseWordCsv('word;meaning\ndoctor;医生\nnurse;护士')
    expect(result.words).toHaveLength(2)
    expect(result.words[0]).toEqual({ word: 'doctor', meaning: '医生', phonetic: undefined })
    expect(result.errors).toHaveLength(0)
  })

  it('分号只在表头声明、整份文件统一使用同一个分隔符', () => {
    const result = parseWordCsv('word;meaning\ndoctor;医生')
    expect(result.words.map((word) => word.word)).toEqual(['doctor'])
  })

  it('含数字的单词在导入阶段就被拦下（拼写环节只能输入字母）', () => {
    const result = parseWordCsv('COVID-19,新冠')
    expect(result.words).toHaveLength(0)
    expect(result.errors[0].message).toContain('不能包含数字')
  })

  it('释义里带分号时按逗号分隔，不会被拆开', () => {
    const result = parseWordCsv('doctor,医生; 主任')
    expect(result.words).toEqual([{ word: 'doctor', meaning: '医生; 主任', phonetic: undefined }])
  })
})


describe('引号与列数边界', () => {
  it('引号内的换行不会被截断成两行', () => {
    const result = parseWordCsv('doctor,"医生\n（也可作动词）",/ˈdɒktə(r)/')
    expect(result.words).toEqual([
      { word: 'doctor', meaning: '医生\n（也可作动词）', phonetic: '/ˈdɒktə(r)/' },
    ])
    expect(result.errors).toHaveLength(0)
  })

  it('引号内的逗号不会被当成分隔符', () => {
    const result = parseWordCsv('doctor,"医生, 博士"')
    expect(result.words[0].meaning).toBe('医生, 博士')
  })

  it('转义引号还原成一个引号', () => {
    const result = parseWordCsv('doctor,"医生 ""医生"""')
    expect(result.words[0].meaning).toBe('医生 "医生"')
  })

  it('引号没有闭合时报错并给出行号', () => {
    const result = parseWordCsv('doctor,医生\nnurse,"护士')
    expect(result.words.map((word) => word.word)).toEqual(['doctor'])
    expect(result.errors).toEqual([{ line: 2, message: '引号没有闭合，请检查这一行的引号' }])
  })

  it('列数超过 3 列时报错并给出行号', () => {
    const result = parseWordCsv('doctor,医生,/dɒk/,多余')
    expect(result.words).toHaveLength(0)
    expect(result.errors[0].line).toBe(1)
    expect(result.errors[0].message).toContain('列数超出 3 列')
  })

  it('CRLF 换行与引号内换行可以同时出现', () => {
    const result = parseWordCsv('word,meaning\r\ndoctor,"医生\n博士"\r\nnurse,护士\r\n')
    expect(result.words.map((word) => word.word)).toEqual(['doctor', 'nurse'])
    expect(result.words[0].meaning).toBe('医生\n博士')
  })

  it('多行引号字段之后的行号仍然正确', () => {
    const result = parseWordCsv('doctor,"医生\n博士"\nnurse')
    expect(result.errors).toEqual([{ line: 3, message: '缺少中文释义：nurse' }])
  })
})
