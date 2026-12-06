import { describe, expect, it } from 'vitest'
import { mixHexColor, mixStops } from '../../src/shared/settings'

describe('mixHexColor', () => {
  it('t=0 返回起始色', () => {
    expect(mixHexColor('#ff0000', '#00ff00', 0)).toBe('#ff0000')
  })

  it('t=1 返回目标色', () => {
    expect(mixHexColor('#ff0000', '#00ff00', 1)).toBe('#00ff00')
  })

  it('中间值按通道线性插值', () => {
    expect(mixHexColor('#000000', '#ffffff', 0.5)).toBe('#808080')
  })

  it('越界比例被夹取', () => {
    expect(mixHexColor('#000000', '#ffffff', -5)).toBe('#000000')
    expect(mixHexColor('#000000', '#ffffff', 5)).toBe('#ffffff')
  })

  it('非法输入回落到白色而不是崩溃', () => {
    expect(mixHexColor('not-a-color', '#000000', 0)).toMatch(/^#[0-9a-f]{6}$/)
  })
})

describe('mixStops', () => {
  it('t=0 完全不混，返回原色标', () => {
    const base = ['#111111', '#222222']
    expect(mixStops(base, ['#aaaaaa', '#bbbbbb'], 0)).toEqual(base)
  })

  it('t=1 完全切到目标配色', () => {
    expect(mixStops(['#000000', '#000000'], ['#ffffff', '#ffffff'], 1)).toEqual(['#ffffff', '#ffffff'])
  })

  it('色标数量不同也能对齐', () => {
    const out = mixStops(['#000000'], ['#ffffff', '#ffffff', '#ffffff'], 0.5)
    expect(out).toHaveLength(3)
    for (const c of out) expect(c).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('目标为空时不改变原色标', () => {
    expect(mixStops(['#123456'], [], 0.8)).toEqual(['#123456'])
  })

  it('不就地修改输入数组', () => {
    const base = ['#000000']
    const other = ['#ffffff']
    mixStops(base, other, 0.5)
    expect(base).toEqual(['#000000'])
    expect(other).toEqual(['#ffffff'])
  })
})
