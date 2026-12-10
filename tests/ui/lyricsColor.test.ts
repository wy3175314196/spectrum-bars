import { describe, expect, it } from 'vitest'
import { driftColor } from '../../src/renderer/ui/lyricsColor'

/** 解析 rgb(r, g, b) */
function parse(color: string): [number, number, number] {
  const m = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color)
  if (!m) throw new Error(`不是 rgb() 字符串：${color}`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

describe('driftColor', () => {
  it('幅度为 0 时原样返回', () => {
    expect(driftColor('#ffffff', 12.5, 0)).toBe('#ffffff')
    expect(driftColor('#8cdcff', 3, 0)).toBe('#8cdcff')
  })

  it('非法颜色原样返回', () => {
    expect(driftColor('red', 10, 0.5)).toBe('red')
  })

  it('纯白也会被染色（否则白字看不出变色）', () => {
    const [r, g, b] = parse(driftColor('#ffffff', 5, 0.4))
    const spread = Math.max(r, g, b) - Math.min(r, g, b)
    expect(spread).toBeGreaterThan(10)
    // 仍然是浅色：亮度不能被拉暗
    expect(Math.min(r, g, b)).toBeGreaterThan(150)
  })

  it('颜色随时间变化', () => {
    const a = driftColor('#ffffff', 0, 0.4)
    const b = driftColor('#ffffff', 6, 0.4)
    const c = driftColor('#ffffff', 12, 0.4)
    expect(new Set([a, b, c]).size).toBe(3)
  })

  it('有色相的颜色：色相摆动但保持亮度', () => {
    const [r, g, b] = parse(driftColor('#8cdcff', 6, 0.5))
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    // 原始颜色亮度约 0.77，漂移后不应明显变暗或变亮
    expect((max + min) / 2 / 255).toBeGreaterThan(0.6)
    expect((max + min) / 2 / 255).toBeLessThan(0.92)
  })

  it('同样的输入给同样的结果（缓存一致）', () => {
    expect(driftColor('#8cdcff', 7.25, 0.4)).toBe(driftColor('#8cdcff', 7.25, 0.4))
  })

  it('幅度越大变化越明显', () => {
    const base = parse(driftColor('#ffffff', 6, 0.01))
    const strong = parse(driftColor('#ffffff', 6, 1))
    const spread = (c: [number, number, number]): number => Math.max(...c) - Math.min(...c)
    expect(spread(strong)).toBeGreaterThan(spread(base))
  })
})
