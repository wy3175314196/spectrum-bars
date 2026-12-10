import type { SpectrumShape } from './settings'

/**
 * 形态能力表。
 *
 * 特效开关在设计上是"独立可勾"，但它们各自隐含了几何前提：
 * 辉光需要"端点"、峰值保持需要"柱顶"、声波线需要"横向基线"、
 * 能量流光需要"柱体内部"。
 *
 * 放在 shared 是因为两边都要用：
 *   - 渲染层按它决定画不画（避免把特效画到没有对应位置的地方）
 *   - 设置面板按它置灰并说明原因（避免开关看起来失灵）
 *
 * 新增形态时如果忘了归类，`shapeCapabilities` 测试会立刻失败。
 */

/** 位置取自极坐标/二维网格，不受横向边缘淡出影响 */
const POLAR_SHAPES = new Set<SpectrumShape>(['radial', 'spiral', 'spokes', 'arcs'])

/** 沿一条线排开：有横向基线和柱端位置（不等于有柱体内部） */
const COLUMN_SHAPES = new Set<SpectrumShape>([
  'bars',
  'stereo',
  'blocks',
  'dots',
  'line',
  'fork',
  'cloud',
  'beads',
  'ridge',
  'area',
  'tiles',
  'ripples'
])

/** 能量流光要沿柱体竖向流动，必须是真正的竖直柱 */
const INNER_FLOW_SHAPES = new Set<SpectrumShape>(['bars', 'stereo', 'blocks'])

/** 峰值块是"柱顶停住的小亮块"，需要明确的柱顶横条 */
const PEAK_HOLD_SHAPES = new Set<SpectrumShape>(['bars', 'stereo', 'blocks', 'dots'])

/** 柱体轮廓变体只对真正画成柱体的形态有意义 */
const BAR_OUTLINE_SHAPES = new Set<SpectrumShape>(['bars', 'stereo'])

export function isPolar(shape: SpectrumShape): boolean {
  return POLAR_SHAPES.has(shape)
}

export function hasColumns(shape: SpectrumShape): boolean {
  return COLUMN_SHAPES.has(shape)
}

export function supportsInnerFlow(shape: SpectrumShape): boolean {
  return INNER_FLOW_SHAPES.has(shape)
}

export function supportsPeakHold(shape: SpectrumShape): boolean {
  return PEAK_HOLD_SHAPES.has(shape)
}

/**
 * 是否存在一条贯通的横向基线（声波线依赖它）。
 *
 * line 除外：它本身就是一条曲线，再叠声波线会画成两条，
 * 用户看到的是「重影」而不是特效。
 */
export function hasBaseline(shape: SpectrumShape): boolean {
  return COLUMN_SHAPES.has(shape) && shape !== 'ridge' && shape !== 'line'
}

/** 柱体轮廓变体是否生效 */
export function supportsBarStyle(shape: SpectrumShape): boolean {
  return BAR_OUTLINE_SHAPES.has(shape)
}

/** 端点冲击波是否成立（需要横向柱端坐标） */
export function supportsEndpointRipple(shape: SpectrumShape): boolean {
  return COLUMN_SHAPES.has(shape) && !POLAR_SHAPES.has(shape) && shape !== 'ridge'
}

/**
 * 每个特效对当前形态是否适用。
 * 键与 EffectSettings 的布尔字段一一对应，供设置面板置灰使用。
 */
export function effectApplicability(shape: SpectrumShape): Record<string, boolean> {
  return {
    bloom: true,
    glow: true,
    peakHold: supportsPeakHold(shape),
    spectrumColor: true,
    aura: true,
    energyFlow: supportsInnerFlow(shape),
    waveform: hasBaseline(shape),
    depth: true,
    depthBlur: true,
    adaptive: true,
    ripple: supportsEndpointRipple(shape),
    verticalGradient: supportsBarStyle(shape),
    bounce: true
  }
}

/** 不适合当前形态时，给用户一句能看懂的解释 */
export function effectInapplicableReason(effect: string, shape: SpectrumShape): string {
  switch (effect) {
    case 'peakHold':
      return `${shape} 没有柱顶横条，峰值块无处安放`
    case 'energyFlow':
      return `${shape} 没有柱体内部，流光无处流动`
    case 'waveform':
      return `${shape} 没有贯通的横向基线，波形会横穿图形`
    case 'ripple':
      return `${shape} 的位置不在横向柱端，光圈会飘在空中`
    case 'verticalGradient':
      return `${shape} 不是竖直柱体，纵向渐变会溢出轮廓`
    default:
      return '当前形态下该特效不适用'
  }
}
