import { describe, expect, it } from 'vitest'
import { SpectrumPalette, spectrumColorAt } from '../../src/renderer/render/Effects'
import type { GradientColors } from '../../src/shared/settings'

function colors(stops: string[]): GradientColors {
  return { palette: 'custom', stops, edge: stops[0] ?? '#000000', core: '#ffffff', hotPalette: 'none' }
}

const base = colors(['#ff0000', '#00ff00', '#0000ff'])

describe('SpectrumPalette', () => {
  it('能量为零时与 spectrumColorAt 一致', () => {
    const palette = new SpectrumPalette()
    palette.configure(base.stops, 8)
    for (let i = 0; i < 8; i++) {
      expect(palette.at(i, i / 7, 0)).toBe(spectrumColorAt(base, i / 7, 0))
    }
  })

  it('同一柱同一能量档位返回同一个字符串实例（缓存生效）', () => {
    const palette = new SpectrumPalette()
    palette.configure(base.stops, 4)
    const first = palette.at(1, 1 / 3, 0.5)
    const second = palette.at(1, 1 / 3, 0.5)
    expect(second).toBe(first)
  })

  it('能量越高越亮', () => {
    const palette = new SpectrumPalette()
    palette.configure(base.stops, 2)
    const dim = palette.at(0, 0, 0)
    const bright = palette.at(0, 0, 1)
    const parse = (s: string): number => s.match(/\d+/g)?.map(Number)[0] ?? 0
    // 首色是纯红：提亮只能把绿蓝通道抬起来
    expect(parse(bright)).toBe(parse(dim))
    expect(bright).not.toBe(dim)
  })

  it('色标变化后重新解析', () => {
    const palette = new SpectrumPalette()
    palette.configure(base.stops, 2)
    const before = palette.at(0, 0, 0)
    palette.configure(['#000000', '#ffffff'], 2)
    expect(palette.at(0, 0, 0)).not.toBe(before)
    expect(palette.at(0, 0, 0)).toBe(spectrumColorAt(colors(['#000000', '#ffffff']), 0, 0))
  })

  it('单色标与空色标不抛错', () => {
    const palette = new SpectrumPalette()
    palette.configure(['#123456'], 2)
    expect(palette.at(0, 0, 0)).toBe('rgb(18, 52, 86)')
    palette.configure([], 2)
    expect(palette.at(0, 0, 0)).toBe('rgb(255, 255, 255)')
  })
})
