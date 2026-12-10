import type { ShapePainter } from './ShapeContext'
import { TAU } from './utils'

/** 每根柱画几圈同心圆 */
const RINGS = 3

/**
 * 涟漪形态：每根柱以基线上的点为圆心画几圈同心圆，半径跟着能量涨落 ——
 * 像每个频段各自激起的水波。
 *
 * 与同心弧（arcs）的区别：arcs 是围绕画面中心的一整圈，
 * 这里是每个频段一个圆心，低频的圈大、高频的圈小，位置关系一目了然。
 */
export const paintRipples: ShapePainter = c => {
  const { ctx, halfs, n, x, edgeAlpha, barWidth, centerY, intensity, colorAt } = c
  ctx.lineWidth = Math.max(1, barWidth * 0.22)

  for (let i = 0; i < n; i++) {
    const half = halfs[i]
    if (half < 2) continue
    const cx = x[i] + barWidth / 2
    const color = colorAt(i)
    const alpha = Math.min(1, edgeAlpha[i] * 1.1)
    ctx.strokeStyle = color
    for (let k = 0; k < RINGS; k++) {
      const r = (half * (k + 1)) / RINGS
      if (r < 1) continue
      // 外圈最淡：像水波向外散开
      ctx.globalAlpha = alpha * (1 - k / RINGS) * (0.55 + 0.45 * intensity)
      ctx.beginPath()
      ctx.arc(cx, centerY, r, 0, TAU)
      ctx.stroke()
    }
    // 圆心亮点：没有它圆圈会显得空
    ctx.globalAlpha = alpha
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(cx, centerY, Math.max(1, barWidth * 0.3), 0, TAU)
    ctx.fill()
  }
}
