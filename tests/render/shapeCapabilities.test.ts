import { describe, expect, it } from 'vitest'
import { SPECTRUM_SHAPES } from '../../src/shared/settings'
import {
  hasBaseline,
  hasColumns,
  isPolar,
  supportsInnerFlow,
  supportsPeakHold
} from '../../src/shared/shapeCapability'

/**
 * 这些断言固定"形态 × 特效"的兼容关系。
 * 新增形态时如果忘了在能力表里归类，这里会立刻暴露。
 */
describe('形态能力表', () => {
  it('每个形态都被某一类覆盖（不会漏网）', () => {
    for (const shape of SPECTRUM_SHAPES) {
      const covered = isPolar(shape) || hasColumns(shape)
      expect(covered, `形态 ${shape} 没有被任何能力分类覆盖`).toBe(true)
    }
  })

  it('极坐标类与横向柱类互斥', () => {
    for (const shape of SPECTRUM_SHAPES) {
      expect(isPolar(shape) && hasColumns(shape), `形态 ${shape} 同时属于两类`).toBe(false)
    }
  })

  it('环形/螺旋/放射/网格都算极坐标', () => {
    for (const shape of ['radial', 'spiral', 'spokes'] as const) {
      expect(isPolar(shape)).toBe(true)
    }
  })

  it('柱内流光只在真正的竖直柱上开启', () => {
    expect(supportsInnerFlow('bars')).toBe(true)
    expect(supportsInnerFlow('stereo')).toBe(true)
    // 山脊是轮廓、点阵云是散点、串珠是圆珠，都没有"柱内"
    expect(supportsInnerFlow('ridge')).toBe(false)
    expect(supportsInnerFlow('cloud')).toBe(false)
    expect(supportsInnerFlow('beads')).toBe(false)
    expect(supportsInnerFlow('radial')).toBe(false)
  })

  it('峰值保持只在有明确柱顶的形态上开启', () => {
    expect(supportsPeakHold('bars')).toBe(true)
    expect(supportsPeakHold('blocks')).toBe(true)
    // 这些没有"柱顶横条"的语义
    expect(supportsPeakHold('ridge')).toBe(false)
    expect(supportsPeakHold('fork')).toBe(false)
    expect(supportsPeakHold('cloud')).toBe(false)
    expect(supportsPeakHold('beads')).toBe(false)
    expect(supportsPeakHold('spokes')).toBe(false)
  })

  it('声波线需要横向基线，山脊、折线与极坐标都没有', () => {
    expect(hasBaseline('bars')).toBe(true)
    // line 本身就是一条曲线，再叠声波线会画成两条
    expect(hasBaseline('line')).toBe(false)
    expect(hasBaseline('ridge')).toBe(false)
    expect(hasBaseline('radial')).toBe(false)
    expect(hasBaseline('spokes')).toBe(false)
  })
})
