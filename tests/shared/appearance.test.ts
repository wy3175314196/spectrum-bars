import { describe, expect, it } from 'vitest'
import { BAR_STYLES, DEFAULT_SETTINGS, LAYOUT_MODES, SPECTRUM_SHAPES } from '../../src/shared/settings'
import { parseSettings } from '../../src/shared/settingsSchema'

describe('外形设置', () => {
  it('新增的非条形形态都可用', () => {
    for (const shape of ['ridge', 'fork', 'cloud', 'beads', 'spokes'] as const) {
      expect(SPECTRUM_SHAPES).toContain(shape)
      const parsed = parseSettings({ appearance: { shape } })
      expect(parsed.appearance.shape).toBe(shape)
    }
  })

  it('非法形态回落默认', () => {
    const parsed = parseSettings({ appearance: { shape: 'hexagon' as never } })
    expect(parsed.appearance.shape).toBe(DEFAULT_SETTINGS.appearance.shape)
  })

  it('柱体轮廓四种变体都能往返', () => {
    for (const barStyle of BAR_STYLES) {
      const parsed = parseSettings({ appearance: { barStyle } })
      expect(parsed.appearance.barStyle).toBe(barStyle)
    }
  })

  it('非法轮廓回落等宽', () => {
    const parsed = parseSettings({ appearance: { barStyle: 'hex' as never } })
    expect(parsed.appearance.barStyle).toBe('flat')
  })

  it('排布模式可切换并校验', () => {
    for (const layoutMode of LAYOUT_MODES) {
      const parsed = parseSettings({ appearance: { layoutMode } })
      expect(parsed.appearance.layoutMode).toBe(layoutMode)
    }
    expect(parseSettings({ appearance: { layoutMode: 'diagonal' as never } }).appearance.layoutMode).toBe(
      'center'
    )
  })

  it('镜像与边缘修饰是布尔开关', () => {
    expect(parseSettings({ appearance: { mirror: false } }).appearance.mirror).toBe(false)
    const edge = parseSettings({ appearance: { edge: { outline: true, hollow: true } } }).appearance.edge
    expect(edge.outline).toBe(true)
    expect(edge.hollow).toBe(true)
    // 非布尔值回落默认
    expect(parseSettings({ appearance: { mirror: 'yes' as never } }).appearance.mirror).toBe(true)
  })

  it('部分提供边缘修饰时另一项保持默认', () => {
    const edge = parseSettings({ appearance: { edge: { hollow: true } } }).appearance.edge
    expect(edge.hollow).toBe(true)
    expect(edge.outline).toBe(DEFAULT_SETTINGS.appearance.edge.outline)
  })

  it('默认是平直柱 + 居中对称 + 无修饰', () => {
    expect(DEFAULT_SETTINGS.appearance.barStyle).toBe('flat')
    expect(DEFAULT_SETTINGS.appearance.layoutMode).toBe('center')
    expect(DEFAULT_SETTINGS.appearance.mirror).toBe(true)
    expect(DEFAULT_SETTINGS.appearance.edge).toEqual({ outline: false, hollow: false })
  })
})
