import { describe, expect, it } from 'vitest'
import { edgeWeight } from '../../src/renderer/render/EdgeFade'

describe('edgeWeight', () => {
  it('两端为 0，中间为 1，左右对称', () => {
    expect(edgeWeight(0, 0.2)).toBe(0)
    expect(edgeWeight(1, 0.2)).toBe(0)
    expect(edgeWeight(0.5, 0.2)).toBe(1)
    expect(edgeWeight(0.1, 0.2)).toBeCloseTo(edgeWeight(0.9, 0.2), 10)
  })

  it('在渐隐带内单调递增', () => {
    let previous = -1
    for (let u = 0; u <= 0.2 + 1e-9; u += 0.01) {
      const weight = edgeWeight(u, 0.2)
      expect(weight).toBeGreaterThanOrEqual(previous)
      previous = weight
    }
    expect(previous).toBeCloseTo(1, 10)
  })

  it('渐隐范围为 0 时恒为 1', () => {
    expect(edgeWeight(0, 0)).toBe(1)
    expect(edgeWeight(0.01, 0)).toBe(1)
  })

  it('渐隐带以外恒为 1', () => {
    expect(edgeWeight(0.25, 0.2)).toBe(1)
    expect(edgeWeight(0.8, 0.2)).toBe(1)
  })
})
