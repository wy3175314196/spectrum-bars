import { HORIZONTAL_PADDING, MAX_BARS, VERTICAL_PADDING } from '../../shared/constants'
import { edgeWeight } from './EdgeFade'

export interface LayoutParams {
  width: number
  height: number
  barWidth: number
  barGap: number
  barRadius: number
  edgeFade: number
  /** center 上下对称居中；bottom 贴画布底边向上生长 */
  layoutMode?: 'center' | 'bottom'
  /** 横向偏移（仅用于边缘淡出的位置计算，不参与尺寸） */
  offsetX?: number
}

/**
 * 柱体几何。柱数由画布宽度、柱宽、间距推导；
 * 所有逐柱数据放在类型化数组里，只有尺寸或参数变化时才重算。
 */
export class Layout {
  width = 0
  height = 0
  count = 0
  barWidth = 0
  gap = 0
  radius = 0
  centerY = 0
  maxHalf = 0

  /** 每根柱的左边缘 x */
  x = new Float32Array(0)
  /** 边缘高度衰减系数 */
  edgeHeight = new Float32Array(0)
  /** 边缘透明度系数 */
  edgeAlpha = new Float32Array(0)

  configure(params: LayoutParams): void {
    this.width = params.width
    this.height = params.height
    this.barWidth = params.barWidth
    this.gap = params.barGap

    // 尺寸只由这里决定；"偏移"在渲染层做整体平移，不参与布局计算。
    // 早先把偏移混进布局里（移动时收缩可用区域），结果移动会连带变形，
    // 和「占屏比例」这个真正的缩放入口冲突。
    const usable = Math.max(0, params.width - 2 * HORIZONTAL_PADDING)
    const pitch = params.barWidth + params.barGap
    const raw = pitch > 0 ? Math.floor((usable + params.barGap) / pitch) : 1
    const count = Math.max(1, Math.min(MAX_BARS, raw))
    this.count = count

    if (this.x.length < count) {
      this.x = new Float32Array(count)
      this.edgeHeight = new Float32Array(count)
      this.edgeAlpha = new Float32Array(count)
    }

    const total = count * pitch - params.barGap
    const startX = (params.width - total) / 2
    const bottomMode = params.layoutMode === 'bottom'
    if (bottomMode) {
      // 贴底生长：中线压到底边，柱子只往上长。
      // 这样所有依赖 centerY 的绘制（含粒子发射点）自动变成"从底边向上"。
      this.centerY = params.height - VERTICAL_PADDING
      this.maxHalf = Math.max(1, params.height - VERTICAL_PADDING * 2)
    } else {
      this.centerY = params.height / 2
      this.maxHalf = Math.max(1, params.height / 2 - VERTICAL_PADDING)
    }
    this.radius = Math.min(params.barRadius, params.barWidth / 2, this.maxHalf)

    for (let i = 0; i < count; i++) {
      const left = startX + i * pitch
      this.x[i] = left
      // 按平移后的位置算边缘权重：偏移把柱体推到画布外时，
      // 该侧自然淡掉，而不是一条硬边。
      const center = left + params.barWidth / 2 + params.width * (params.offsetX ?? 0)
      const weight = edgeWeight(center / params.width, params.edgeFade)
      this.edgeHeight[i] = weight
      this.edgeAlpha[i] = weight
    }
  }
}
