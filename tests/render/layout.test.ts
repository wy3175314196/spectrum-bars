import { describe, expect, it } from 'vitest'
import { Layout } from '../../src/renderer/render/Layout'
import { HORIZONTAL_PADDING, MAX_BARS, VERTICAL_PADDING } from '../../src/shared/constants'

const params = { width: 1200, height: 400, barWidth: 6, barGap: 4, barRadius: 3, edgeFade: 0.18 }

describe('Layout', () => {
  it('柱数由宽度、柱宽、间距推导，整体水平居中', () => {
    const layout = new Layout()
    layout.configure(params)
    const pitch = params.barWidth + params.barGap
    const expected = Math.floor((params.width - 2 * HORIZONTAL_PADDING + params.barGap) / pitch)
    expect(layout.count).toBe(expected)

    const first = layout.x[0]
    const last = layout.x[layout.count - 1] + params.barWidth
    expect(first).toBeCloseTo(params.width - last, 3)
    expect(first).toBeGreaterThanOrEqual(HORIZONTAL_PADDING - 1e-3)

    for (let i = 1; i < layout.count; i++) {
      expect(layout.x[i] - layout.x[i - 1]).toBeCloseTo(pitch, 3)
    }
  })

  it('两端柱的高度与透明度权重都小于中间柱，且左右对称', () => {
    const layout = new Layout()
    layout.configure(params)
    const middle = Math.floor(layout.count / 2)
    expect(layout.edgeHeight[0]).toBeLessThan(0.2)
    expect(layout.edgeAlpha[0]).toBeLessThan(0.2)
    expect(layout.edgeHeight[middle]).toBe(1)
    expect(layout.edgeAlpha[middle]).toBe(1)
    for (let i = 0; i < layout.count; i++) {
      const mirror = layout.count - 1 - i
      expect(layout.edgeHeight[i]).toBeCloseTo(layout.edgeHeight[mirror], 5)
      expect(layout.edgeAlpha[i]).toBeCloseTo(layout.edgeAlpha[mirror], 5)
    }
  })

  it('渐隐范围为 0 时不做任何衰减', () => {
    const layout = new Layout()
    layout.configure({ ...params, edgeFade: 0 })
    for (let i = 0; i < layout.count; i++) {
      expect(layout.edgeHeight[i]).toBe(1)
      expect(layout.edgeAlpha[i]).toBe(1)
    }
  })

  it('圆角不超过柱宽的一半', () => {
    const layout = new Layout()
    layout.configure({ ...params, barWidth: 8, barRadius: 20 })
    expect(layout.radius).toBe(4)
  })

  it('柱数不超过上限', () => {
    const layout = new Layout()
    layout.configure({ ...params, width: 4000, barWidth: 2, barGap: 0 })
    expect(layout.count).toBe(MAX_BARS)
  })

  it('柱子不会顶到画布上下边界', () => {
    const layout = new Layout()
    layout.configure(params)
    expect(layout.centerY - layout.maxHalf).toBeGreaterThanOrEqual(VERTICAL_PADDING - 1e-6)
    expect(layout.centerY + layout.maxHalf).toBeLessThanOrEqual(params.height - VERTICAL_PADDING + 1e-6)
  })

  it('画布极窄时仍至少有一根柱', () => {
    const layout = new Layout()
    layout.configure({ ...params, width: 10 })
    expect(layout.count).toBe(1)
  })
})
