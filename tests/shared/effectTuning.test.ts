import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/shared/settings'
import { parseSettings } from '../../src/shared/settingsSchema'

/**
 * 特效细调参数。
 *
 * 设计契约：
 *   1. 全部是相对倍率，默认 1 = 标准观感
 *   2. 范围 0..3，越界夹住而不是丢弃
 *   3. 一个坏值不影响其它项（历史上被 .catch 整块清空坑过一次）
 */
describe('特效细调', () => {
  const T = DEFAULT_SETTINGS.appearance.effects.tuning

  it('默认值全是标准倍率', () => {
    expect(T.bloomSize).toBe(1)
    expect(T.peakFall).toBe(1)
    expect(T.auraStrength).toBe(1)
    expect(T.bounceStrength).toBe(1)
  })

  it('冲击波数量的默认值落在 1..3 内', () => {
    expect(T.rippleCount).toBeGreaterThanOrEqual(1)
    expect(T.rippleCount).toBeLessThanOrEqual(3)
  })

  it('可以单独调某一项而不影响其它', () => {
    const parsed = parseSettings({ appearance: { effects: { tuning: { bloomSize: 2 } } } })
    const t = parsed.appearance.effects.tuning
    expect(t.bloomSize).toBe(2)
    expect(t.bloomBright).toBe(T.bloomBright)
    expect(t.peakFall).toBe(T.peakFall)
  })

  it('越界值被夹到 0..3 而不是丢弃', () => {
    const parsed = parseSettings({
      appearance: { effects: { tuning: { bloomSize: 99, auraSize: -5 } } }
    })
    expect(parsed.appearance.effects.tuning.bloomSize).toBe(3)
    expect(parsed.appearance.effects.tuning.auraSize).toBe(0)
  })

  it('坏值被跳过，好值保留', () => {
    const parsed = parseSettings({
      appearance: {
        effects: { tuning: { bloomSize: 2, peakFall: 'x' as never, auraSize: 1.5 } }
      }
    })
    const t = parsed.appearance.effects.tuning
    expect(t.bloomSize).toBe(2)
    expect(t.auraSize).toBe(1.5)
    // 坏值回落到默认，而不是变成 NaN
    expect(t.peakFall).toBe(T.peakFall)
  })

  it('整块类型错误时回落到默认', () => {
    const parsed = parseSettings({ appearance: { effects: { tuning: 'bad' as never } } })
    expect(parsed.appearance.effects.tuning).toEqual(T)
  })

  it('旧配置文件（没有 tuning 字段）能正常读取', () => {
    const parsed = parseSettings({ appearance: { effects: { bloom: false } } })
    expect(parsed.appearance.effects.bloom).toBe(false)
    expect(parsed.appearance.effects.tuning).toEqual(T)
  })
})
