import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/shared/settings'
import { parseSettings } from '../../src/shared/settingsSchema'

/**
 * 每首歌单独的时间轴偏移。
 *
 * 现实里不同 LRC 的时间轴基准并不一致（翻录、Live、Remaster 版很常见），
 * 一个全局偏移永远只能对上一部分歌。这里保证：
 *   1. 单曲偏移能存能读
 *   2. 脏数据不会污染整张表
 *   3. 范围足够宽（蓝牙/投屏延迟可能好几秒）
 */
describe('单曲时间轴偏移', () => {
  it('默认是空表', () => {
    expect(DEFAULT_SETTINGS.lyrics.offsetOverrides).toEqual({})
  })

  it('可以按歌曲键存任意整数毫秒', () => {
    const parsed = parseSettings({
      lyrics: { offsetOverrides: { '莫忙\u0000乡野低频': 1500, '月光光\u0000任素汐': -800 } }
    })
    expect(parsed.lyrics.offsetOverrides['莫忙\u0000乡野低频']).toBe(1500)
    expect(parsed.lyrics.offsetOverrides['月光光\u0000任素汐']).toBe(-800)
  })

  it('非法值被逐项丢弃，好值保留', () => {
    const parsed = parseSettings({
      lyrics: { offsetOverrides: { good: 500, bad: 'x' as never, nan: Number.NaN as never } }
    })
    expect(parsed.lyrics.offsetOverrides.good).toBe(500)
    expect(parsed.lyrics.offsetOverrides.bad).toBeUndefined()
    expect(parsed.lyrics.offsetOverrides.nan).toBeUndefined()
  })

  it('整体类型错误时回落空表', () => {
    expect(parseSettings({ lyrics: { offsetOverrides: 'nope' as never } }).lyrics.offsetOverrides).toEqual({})
  })

  it('偏移范围放宽到 ±15 秒', () => {
    // 蓝牙耳机/投屏的延迟可能远超 1 秒，范围不能太窄
    expect(parseSettings({ lyrics: { offsetMs: 12000 } }).lyrics.offsetMs).toBe(12000)
    expect(parseSettings({ lyrics: { offsetMs: -12000 } }).lyrics.offsetMs).toBe(-12000)
    // 超出范围会被夹到边界
    expect(parseSettings({ lyrics: { offsetMs: 99999 } }).lyrics.offsetMs).toBe(15000)
    expect(parseSettings({ lyrics: { offsetMs: -99999 } }).lyrics.offsetMs).toBe(-15000)
  })
})
