import { ringAngle, ringGeometry } from '../geometry'
import type { ShapePainter } from './ShapeContext'
import { TAU } from './utils'

/**
 * 辐射形态：绕中心排成圆环，低频在正下方
 */
export const paintRadial: ShapePainter = c => {
  const ctx = c.ctx
  const { n, levels, barWidth, ends, intensity, colorAt } = c

  // 环形：柱子绕中心辐射成一圈，低频在正下方。
  // 强化点：内圈两道辅助环 + 柱端光点 + 能量提亮。
  const geo = ringGeometry(n, c.cssWidth, c.cssHeight, 0.2)
  const cx = geo.centerX
  const cy = geo.centerY

  // 内圈辅助环：给"环"一个明确的基座，不再是悬空的扇块
  ctx.globalAlpha = 0.22 * intensity
  ctx.strokeStyle = ends.last
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(cx, cy, geo.innerRadius, 0, TAU)
  ctx.stroke()
  ctx.globalAlpha = 0.1 * intensity
  ctx.beginPath()
  ctx.arc(cx, cy, geo.innerRadius + geo.maxLength, 0, TAU)
  ctx.stroke()

  ctx.globalAlpha = 1
  for (let i = 0; i < n; i++) {
    const level = levels[i]
    if (level < 0.008) continue
    const angle = ringAngle(i, n)
    const halfAngle = geo.angularWidth / 2
    const outer = geo.innerRadius + level * geo.maxLength
    // 极坐标布局不能用横向 edgeAlpha：
    // 它按「离画布左右边多远」衰减，套在圆环上会让左右两半整体消失。
    const alpha = 1
    const color = colorAt(i)

    // 扇环主体：外发光 + 实心
    if (intensity > 0.05) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = alpha * 0.16 * intensity
      ctx.strokeStyle = typeof color === 'string' ? color : ends.first
      ctx.lineWidth = 4
      ctx.beginPath()
      ctx.arc(cx, cy, outer, angle - halfAngle, angle + halfAngle)
      ctx.stroke()
      ctx.restore()
    }
    ctx.globalAlpha = alpha
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(cx, cy, outer, angle - halfAngle, angle + halfAngle)
    ctx.arc(cx, cy, geo.innerRadius, angle + halfAngle, angle - halfAngle, true)
    ctx.closePath()
    ctx.fill()

    // 柱端光点：高能量时才亮，像环上跳动的火花
    if (level > 0.45) {
      const ex = cx + Math.cos(angle) * outer
      const ey = cy + Math.sin(angle) * outer
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = alpha * level * 0.75
      ctx.fillStyle = '#ffffff'
      ctx.beginPath()
      ctx.arc(ex, ey, Math.max(1.2, barWidth * 0.45), 0, TAU)
      ctx.fill()
      ctx.restore()
    }
  }
}
