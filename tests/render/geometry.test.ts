import { describe, expect, it } from 'vitest'
import { ringAngle, ringGeometry, spiralAngle, spiralRadius, TAU } from '../../src/renderer/render/geometry'

describe('ringGeometry', () => {
  it('内圈半径随短边缩放', () => {
    const small = ringGeometry(64, 800, 400)
    const big = ringGeometry(64, 1600, 800)
    expect(big.innerRadius).toBeGreaterThan(small.innerRadius)
  })

  it('柱长上限不会超出画布：内圈 + 柱长小于短边一半', () => {
    const g = ringGeometry(64, 600, 300)
    expect(g.innerRadius + g.maxLength).toBeLessThanOrEqual(300 / 2 + 1)
  })

  it('中心点落在画布正中', () => {
    const g = ringGeometry(32, 800, 400)
    expect(g.centerX).toBe(400)
    expect(g.centerY).toBe(200)
  })

  it('角度宽度随柱数收缩', () => {
    const few = ringGeometry(16, 800, 400)
    const many = ringGeometry(64, 800, 400)
    expect(many.angularWidth).toBeLessThan(few.angularWidth)
  })

  it('柱数为 0 时不产生 NaN', () => {
    const g = ringGeometry(0, 800, 400)
    expect(Number.isFinite(g.angularWidth)).toBe(true)
  })
})

describe('ringAngle', () => {
  it('第一根从正下方开始', () => {
    expect(ringAngle(0, 8)).toBeCloseTo(Math.PI / 2, 6)
  })

  it('绕满一圈', () => {
    const a0 = ringAngle(0, 8)
    const a8 = ringAngle(8, 8)
    expect(a8 - a0).toBeCloseTo(TAU, 6)
  })

  it('角度均匀分布', () => {
    const step = ringAngle(1, 10) - ringAngle(0, 10)
    expect(step).toBeCloseTo(TAU / 10, 6)
  })

  it('柱数为 0 时返回 0', () => {
    expect(ringAngle(0, 0)).toBe(0)
  })
})

describe('spiralRadius / spiralAngle', () => {
  it('半径从内到外增长', () => {
    const r0 = spiralRadius(0, 100, 20, 200)
    const rLast = spiralRadius(99, 100, 20, 200)
    expect(r0).toBe(20)
    expect(rLast).toBeCloseTo(220, 6)
  })

  it('螺旋总角度等于 turns 圈', () => {
    const start = spiralAngle(0, 100, 3)
    const end = spiralAngle(100, 100, 3)
    expect(end - start).toBeCloseTo(TAU * 3, 6)
  })

  it('单柱时半径为内圈', () => {
    expect(spiralRadius(0, 1, 20, 200)).toBe(20)
  })

  it('柱数为 0 时角度为 0', () => {
    expect(spiralAngle(0, 0, 3)).toBe(0)
  })
})
