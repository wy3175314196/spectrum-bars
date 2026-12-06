/**
 * 环形 / 螺旋形态的极坐标换算。
 *
 * 抽成纯函数便于单测：角度、内外半径一旦算错，画面上就是一圈错位的柱子，
 * 靠肉眼调参非常低效。
 */

/** 完整一圈 */
export const TAU = Math.PI * 2

export interface RingGeometry {
  centerX: number
  centerY: number
  /** 内圈半径：柱子起点 */
  innerRadius: number
  /** 单根柱最大长度 */
  maxLength: number
  /** 每根柱占的角度（弧度） */
  angularWidth: number
}

/**
 * 计算环形布局。
 *
 * 半径取短边的一定比例，保证在宽扁窗口里也不会溢出。
 * @param count 柱数
 * @param width 画布宽
 * @param height 画布高
 * @param thickness 内圈半径占短边的比例（0.12~0.3 比较好看）
 */
export function ringGeometry(count: number, width: number, height: number, thickness = 0.2): RingGeometry {
  const short = Math.min(width, height)
  const innerRadius = Math.max(12, short * thickness)
  // 柱长上限要留出内圈和边距，否则最长柱会顶到画布外
  const maxLength = Math.max(8, short * 0.5 - innerRadius - 8)
  const step = count > 0 ? TAU / count : TAU
  return {
    centerX: width / 2,
    centerY: height / 2,
    innerRadius,
    maxLength,
    // 柱宽占步长的比例，留出间隙
    angularWidth: step * 0.72
  }
}

/**
 * 第 i 根柱的角度。
 * 从正下方开始逆时针绕一圈，这样低频落在底部，
 * 和条形图「低频在左」的直觉一致。
 */
export function ringAngle(index: number, count: number): number {
  if (count <= 0) return 0
  return Math.PI / 2 + (index / count) * TAU
}

/**
 * 螺旋：角度随进度累加 turns 圈，半径从内到外线性增长，
 * 形成"从中心盘绕出去"的观感。
 */
export function spiralRadius(index: number, count: number, innerRadius: number, maxLength: number): number {
  if (count <= 1) return innerRadius
  return innerRadius + maxLength * (index / (count - 1))
}

/** 螺旋角度：总角度 = turns 圈 */
export function spiralAngle(index: number, count: number, turns: number): number {
  if (count <= 0) return 0
  return Math.PI / 2 + (index / count) * TAU * turns
}
