import { spiralAngle, spiralRadius } from '../geometry'
import type { ShapePainter } from './ShapeContext'
import { TAU } from './utils'

/**
 * 螺旋形态：沿阿基米德螺线排布，越往外越稀疏
 */
export const paintSpiral: ShapePainter = shapeCtx => {
  const ctx = shapeCtx.ctx
  const { n, levels, barWidth, edgeAlpha, ends, intensity, colorAt } = shapeCtx

  // 螺旋：半径随索引增长、角度累加数圈，柱子从中心盘绕出去。
  // 每根柱画成沿半径方向的一段粗线，像一条能量臂。
  const short = Math.min(shapeCtx.cssWidth, shapeCtx.cssHeight)
  const inner = short * 0.07
  const span = short * 0.36
  const turns = 3
  ctx.globalAlpha = 1
  ctx.lineCap = 'round'
  for (let i = 0; i < n; i++) {
    const level = levels[i]
    if (level < 0.008) continue
    const angle = spiralAngle(i, n, turns)
    const r = spiralRadius(i, n, inner, span)
    const len = 6 + level * span * 0.42
    const cx = shapeCtx.cssWidth / 2
    const cy = shapeCtx.cssHeight / 2
    const color = colorAt(i)
    const alpha = Math.max(edgeAlpha[i], 0.3)
    const c = Math.cos(angle)
    const s = Math.sin(angle)

    // 外发光：粗线低透明，模拟能量臂的光晕
    if (intensity > 0.05) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = alpha * 0.2 * intensity
      ctx.strokeStyle = typeof color === 'string' ? color : ends.first
      ctx.lineCap = 'round'
      ctx.lineWidth = Math.max(5, Math.min(14, barWidth * 2.4))
      ctx.beginPath()
      ctx.moveTo(cx + c * r, cy + s * r)
      ctx.lineTo(cx + c * (r + len), cy + s * (r + len))
      ctx.stroke()
      ctx.restore()
    }

    // 主臂
    ctx.globalAlpha = alpha
    ctx.strokeStyle = color
    ctx.lineCap = 'round'
    ctx.lineWidth = Math.max(1.5, Math.min(6, barWidth * 0.8))
    ctx.beginPath()
    ctx.moveTo(cx + c * r, cy + s * r)
    ctx.lineTo(cx + c * (r + len), cy + s * (r + len))
    ctx.stroke()

    // 臂端亮点：能量落点
    if (level > 0.4) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = alpha * level * 0.8
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(cx + c * (r + len), cy + s * (r + len), Math.max(1.2, barWidth * 0.42), 0, TAU)
      ctx.fill()
      ctx.restore()
    }
  }
}
