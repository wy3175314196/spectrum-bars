import { describe, expect, it } from 'vitest'
import { scoreLyricName, songKey } from '../../src/main/system/MediaWatcher'

/**
 * 歌词文件名评分 —— 自动匹配与候选列表共用的唯一实现。
 *
 * 背景：短标题（1–3 字）曾经被完全排除在模糊匹配之外，因为"包含"匹配
 * 会让「雨」命中「夜雨时」。但这导致大量两三个字的中文歌名（「莫忙」）
 * 永远匹配不到：文件明明在，界面却什么都不显示。
 */
describe('scoreLyricName', () => {
  it('「歌手 - 歌名」完全对应得分最高', () => {
    expect(scoreLyricName('乡野低频 - 莫忙.lrc', '莫忙', '乡野低频')).toBe(1000)
  })

  it('只有歌名本身次之', () => {
    expect(scoreLyricName('莫忙.lrc', '莫忙', '')).toBe(900)
  })

  it('「歌名 - 歌手」排在第三档', () => {
    expect(scoreLyricName('看得最远的地方 - 毛不易.lrc', '看得最远的地方', '')).toBe(800)
  })

  it('两字歌名能从「歌手 - 歌名」文件名里匹配到', () => {
    expect(scoreLyricName('乡野低频 - 莫忙.lrc', '莫忙', '')).toBe(500)
  })

  it('短标题不会被"包含"误伤（夜雨时 ≠ 雨）', () => {
    expect(scoreLyricName('夜雨时.lrc', '雨', '')).toBe(0)
    expect(scoreLyricName('雨夜.lrc', '雨', '')).toBe(0)
  })

  it('短标题的反序命名也能命中（雨 - 某歌手）', () => {
    // 本地命名并不统一：既有「歌手 - 歌名」也有「歌名 - 歌手」
    expect(scoreLyricName('雨 - 某歌手.lrc', '雨', '')).toBeGreaterThan(0)
  })

  it('长标题按包含匹配，且越接近分数越高', () => {
    const exact = scoreLyricName('X - 看得最远的地方.lrc', '看得最远的地方', '')
    const withVersion = scoreLyricName('X - 看得最远的地方 (Live版).lrc', '看得最远的地方', '')
    expect(exact).toBeGreaterThan(withVersion)
    expect(withVersion).toBeGreaterThan(0)
  })

  it('短标题带版本后缀也能命中', () => {
    // 「乡野低频-莫忙(live版)」显然还是同一首歌，不能因为多了后缀就漏掉
    expect(scoreLyricName('乡野低频 - 莫忙 (Live版).lrc', '莫忙', '')).toBeGreaterThan(0)
  })

  it('完全无关的文件得 0 分', () => {
    expect(scoreLyricName('完全不相干的歌.lrc', '莫忙', '')).toBe(0)
  })

  it('非 .lrc 文件得 0 分', () => {
    expect(scoreLyricName('莫忙.txt', '莫忙', '')).toBe(0)
  })

  it('空标题得 0 分', () => {
    expect(scoreLyricName('莫忙.lrc', '', '')).toBe(0)
  })

  it('大小写与空格差异不影响匹配', () => {
    expect(scoreLyricName('Artist - Song Name.lrc', 'song name', 'artist')).toBe(1000)
  })
})

/**
 * 手动指定的作用域。
 *
 * 曾经的 bug：手动指定写进全局 manualFile，优先级高于一切。
 * 结果是为 A 歌指定歌词后，切到 B 歌仍显示 A 的歌词 ——
 * 用户看到的是"歌词和歌对不上"，而且越点越乱。
 *
 * 现在只认 overrides（键是歌名+歌手），换歌自然换歌词。
 */
describe('手动指定的作用域', () => {
  it('overrides 的键包含歌名与歌手，不同歌不会互相命中', () => {
    const a = songKey('莫忙', '乡野低频')
    const b = songKey('TEAR PHONK', '7CEAN/SEVENOP')
    expect(a).not.toBe(b)
  })

  it('同一首歌的不同写法归一化后得到同一个键', () => {
    expect(songKey('莫忙', '乡野低频')).toBe(songKey(' 莫忙 ', '乡野低频'))
  })

  it('只有歌名也能生成稳定的键', () => {
    expect(songKey('莫忙', '')).toBe(songKey('莫忙', ''))
  })
})
