import type { ShapePainter } from './ShapeContext'
import { TAU } from './utils'

/**
 * 辐条形态：从中心向外发射的放射线。
 *
 * 位置取自极坐标，因此**不能用横向 edgeAlpha** ——
 * 那个系数按「离画布左右边多远」衰减，套在圆上会让左右两半整体消失。
 */
export const paintSpokes: ShapePainter = c => {
  const ctx = c.ctx
  const { n, levels, barWidth, colorAt } = c

  // 放射条：每根频谱是一条从中心向外的直条，绕满 360°。
  // 位置取自极坐标，因此**不能用横向 edgeAlpha** ——
  // 那个系数按"离画布左右边多远"衰减，套在圆上会让左右两半整体消失。
  const cx = c.cssWidth / 2
  const cy = c.cssHeight / 2
  const short = Math.min(c.cssWidth, c.cssHeight)
  const inner = short * 0.1
  const span = short * 0.36
  ctx.lineCap = 'round'
  for (let i = 0; i < n; i++) {
    const level = levels[i]
    if (level < 0.01) continue
    const angle = (i / n) * TAU - Math.PI / 2
    const len = level * span
    const color = colorAt(i)
    const alpha = 1
    const w = Math.max(2, barWidth * 0.8)
    ctx.globalAlpha = alpha
    ctx.strokeStyle = color
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner)
    ctx.lineTo(cx + Math.cos(angle) * (inner + len), cy + Math.sin(angle) * (inner + len))
    ctx.stroke()
    // 条端高光：冲淡的白色小段，让"端点"有亮度
    if (len > 12) {
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = alpha * 0.55
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = Math.max(1, w * 0.4)
      ctx.beginPath()
      ctx.moveTo(cx + Math.cos(angle) * (inner + len * 0.86), cy + Math.sin(angle) * (inner + len * 0.86))
      ctx.lineTo(cx + Math.cos(angle) * (inner + len), cy + Math.sin(angle) * (inner + len))
      ctx.stroke()
      ctx.globalCompositeOperation = 'source-over'
    }
  }

  ctx.globalAlpha = 1
}
