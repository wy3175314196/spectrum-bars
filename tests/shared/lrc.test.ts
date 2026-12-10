import { describe, expect, it } from 'vitest'
import { findCurrentLine, parseLrc } from '../../src/shared/lyrics/lrc'

describe('parseLrc', () => {
  it('解析标准时间戳', () => {
    const doc = parseLrc('[00:12.34]第一句\n[00:15.67]第二句')
    expect(doc.lines).toHaveLength(2)
    expect(doc.lines[0]).toEqual({ time: 12340, text: '第一句' })
    expect(doc.lines[1]).toEqual({ time: 15670, text: '第二句' })
  })

  it('支持省略小数的写法', () => {
    const doc = parseLrc('[01:05]整秒')
    expect(doc.lines[0].time).toBe(65000)
  })

  it('毫秒三位精度', () => {
    const doc = parseLrc('[00:01.234]精确')
    expect(doc.lines[0].time).toBe(1234)
  })

  it('一行多个时间戳展开成多条', () => {
    const doc = parseLrc('[00:10.00][01:20.00]副歌')
    expect(doc.lines).toHaveLength(2)
    expect(doc.lines[0].time).toBe(10000)
    expect(doc.lines[1].time).toBe(80000)
    expect(doc.lines.every(l => l.text === '副歌')).toBe(true)
  })

  it('读取元信息', () => {
    const doc = parseLrc('[ti:测试歌]\n[ar:某某]\n[offset:500]\n[00:01.00]内容')
    expect(doc.meta.title).toBe('测试歌')
    expect(doc.meta.artist).toBe('某某')
    expect(doc.meta.offset).toBe(500)
  })

  it('按时间排序，即使源文件乱序', () => {
    const doc = parseLrc('[00:20.00]后\n[00:10.00]前')
    expect(doc.lines[0].text).toBe('前')
    expect(doc.lines[1].text).toBe('后')
  })

  it('空行与无时间戳的行被忽略', () => {
    const doc = parseLrc('\n随便一行没有时间戳\n[00:01.00]有效\n')
    expect(doc.lines).toHaveLength(1)
  })

  it('空内容返回空文档', () => {
    expect(parseLrc('').lines).toEqual([])
  })

  it('空歌词文本保留为间奏标记', () => {
    const doc = parseLrc('[00:05.00]')
    expect(doc.lines[0]).toEqual({ time: 5000, text: '' })
  })

  it('过滤中文 LRC 里的制作信息行', () => {
    const doc = parseLrc(
      [
        '[00:00.00]作词: 某某',
        '[00:00.50]作曲: 某人',
        '[00:01.00]编曲: 某团队',
        '[00:02.00]第一句真正的歌词',
        '[00:03.00]混音: 某工作室'
      ].join('\n')
    )
    expect(doc.lines).toHaveLength(1)
    expect(doc.lines[0].text).toBe('第一句真正的歌词')
  })

  it('不误伤以「曲」结尾的普通歌词', () => {
    const doc = parseLrc('[00:01.00]这是一首曲子')
    expect(doc.lines).toHaveLength(1)
  })
})

describe('findCurrentLine', () => {
  const lines = [
    { time: 1000, text: 'a' },
    { time: 2000, text: 'b' },
    { time: 3000, text: 'c' }
  ]

  it('前奏返回 -1', () => {
    expect(findCurrentLine(lines, 500)).toBe(-1)
  })

  it('正好命中时间点', () => {
    expect(findCurrentLine(lines, 2000)).toBe(1)
  })

  it('区间内返回前一行', () => {
    expect(findCurrentLine(lines, 2500)).toBe(1)
  })

  it('超过最后一行仍返回最后一行', () => {
    expect(findCurrentLine(lines, 99999)).toBe(2)
  })

  it('空歌词返回 -1', () => {
    expect(findCurrentLine([], 5000)).toBe(-1)
  })
})

describe('parseLrc 逐字时间轴', () => {
  it('解析 <mm:ss.xx> 标记，正文里不留标记', () => {
    const doc = parseLrc('[00:01.00]<00:01.00>第一<00:01.50>句')
    expect(doc.lines[0].text).toBe('第一句')
    expect(doc.lines[0].words).toEqual([
      { time: 1000, text: '第一' },
      { time: 1500, text: '句' }
    ])
  })

  it('没有标记的行不带 words 字段', () => {
    const doc = parseLrc('[00:01.00]普通一句')
    expect(doc.lines[0].words).toBeUndefined()
  })

  it('标记与行时间戳混在一起也能解析', () => {
    const doc = parseLrc('[00:10.00][01:20.00]<00:10.00>副<00:10.50>歌')
    expect(doc.lines).toHaveLength(2)
    expect(doc.lines[0].text).toBe('副歌')
    expect(doc.lines[0].words?.[1].time).toBe(10500)
  })
})
