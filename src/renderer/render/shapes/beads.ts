import type { ShapePainter } from './ShapeContext'
import { TAU } from './utils'

/**
 * 串珠形态：柱体化成沿高度排开的一串圆点，珠子之间用细线串起来
 */
export const paintBeads: ShapePainter = c => {
  const { ctx, halfs, n, x, levels, barWidth, centerY, mirrored, colorAt } = c
  const color = colorAt(0)

  if (n === 0) return
  const cx = (i: number): number => x[i] + barWidth / 2
  const dirs = mirrored ? [1, -1] : [1]
  for (const dir of dirs) {
    // 串线：把珠子连成一串
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(0.8, barWidth * 0.22)
    ctx.globalAlpha *= 0.55
    ctx.beginPath()
    ctx.moveTo(cx(0), centerY - dir * halfs[0])
    for (let i = 1; i < n; i++) ctx.lineTo(cx(i), centerY - dir * halfs[i])
    ctx.stroke()
    ctx.globalAlpha /= 0.55
    // 珠子
    ctx.fillStyle = color
    for (let i = 0; i < n; i++) {
      const r = Math.max(1.2, Math.min(barWidth * 1.7, 1.2 + levels[i] * barWidth * 2.2))
      ctx.beginPath()
      ctx.arc(cx(i), centerY - dir * halfs[i], r, 0, TAU)
      ctx.fill()
    }
  }
}
