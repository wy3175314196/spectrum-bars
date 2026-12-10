import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, mergeSettings, OVERLAY_SHAPES, SPECTRUM_SHAPES } from '../../src/shared/settings'
import { parseSettings } from '../../src/shared/settingsSchema'

describe('叠加形态', () => {
  it('默认不叠加', () => {
    expect(DEFAULT_SETTINGS.appearance.shape2).toBe('none')
    expect(DEFAULT_SETTINGS.appearance.shape2Opacity).toBeGreaterThan(0)
    expect(DEFAULT_SETTINGS.appearance.shape2Opacity).toBeLessThanOrEqual(1)
  })

  it('可选值覆盖全部形态外加 none', () => {
    expect(OVERLAY_SHAPES).toContain('none')
    for (const shape of SPECTRUM_SHAPES) expect(OVERLAY_SHAPES).toContain(shape)
  })

  it('任意形态都能作为叠加层并往返', () => {
    for (const shape of SPECTRUM_SHAPES) {
      const parsed = parseSettings({ appearance: { shape2: shape } })
      expect(parsed.appearance.shape2).toBe(shape)
    }
    expect(parseSettings({ appearance: { shape2: 'none' } }).appearance.shape2).toBe('none')
  })

  it('非法叠加形态回落到不叠加，主形态不受影响', () => {
    const parsed = parseSettings({ appearance: { shape: 'radial', shape2: 'hexagon' } })
    expect(parsed.appearance.shape2).toBe('none')
    expect(parsed.appearance.shape).toBe('radial')
  })

  it('透明度被夹取到 0..1', () => {
    expect(parseSettings({ appearance: { shape2Opacity: 5 } }).appearance.shape2Opacity).toBe(1)
    expect(parseSettings({ appearance: { shape2Opacity: -2 } }).appearance.shape2Opacity).toBe(0)
  })

  it('旧配置（没有 shape2 字段）照常读取', () => {
    const parsed = parseSettings({ version: 1, appearance: { shape: 'bars' } })
    expect(parsed.appearance.shape2).toBe('none')
  })

  it('设置叠加层不影响其它外观字段', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, {
      appearance: { shape2: 'area', shape2Opacity: 0.3 }
    })
    expect(next.appearance.shape2).toBe('area')
    expect(next.appearance.shape2Opacity).toBe(0.3)
    expect(next.appearance.shape).toBe(DEFAULT_SETTINGS.appearance.shape)
    expect(next.appearance.gradient).toEqual(DEFAULT_SETTINGS.appearance.gradient)
  })
})

describe('新增形态', () => {
  it('声波面与同心弧都在形态列表里', () => {
    expect(SPECTRUM_SHAPES).toContain('area')
    expect(SPECTRUM_SHAPES).toContain('arcs')
    expect(parseSettings({ appearance: { shape: 'area' } }).appearance.shape).toBe('area')
    expect(parseSettings({ appearance: { shape: 'arcs' } }).appearance.shape).toBe('arcs')
  })
})
