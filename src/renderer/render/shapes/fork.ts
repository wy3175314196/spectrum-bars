import type { ShapePainter } from './ShapeContext'

/**
 * 叉形形态：每根柱顶端分叉成两股，像枝桠。
 */
export const paintFork: ShapePainter = c => {
  const { ctx, halfs, n, x, levels, barWidth, centerY, mirrored, intensity, colorAt } = c
  const color = colorAt(0)
  ctx.strokeStyle = color
  ctx.lineCap = 'round'
  for (let i = 0; i < n; i++) {
    const half = halfs[i]
    if (half < 2) continue
    const cx = x[i] + barWidth / 2
    // 张开角 18°~62°，跟着能量走
    const spread = (0.32 + levels[i] * 0.75) * intensity
    const len = Math.max(4, barWidth * 2.6 + half * 0.16)
    ctx.lineWidth = Math.max(1, barWidth * 0.45)
    const dirs = mirrored ? [1, -1] : [1]
    for (const dir of dirs) {
      const tipY = centerY - dir * half
      const sign = -dir
      // 柱身：从基线到分叉点。没有这一段时整排只剩"刻度线"，
      // 看不出它是从频谱长出来的分叉条。
      ctx.beginPath()
      ctx.moveTo(cx, centerY)
      ctx.lineTo(cx, tipY)
      ctx.stroke()
      // 两个叉角
      ctx.beginPath()
      ctx.moveTo(cx, tipY)
      ctx.lineTo(cx - Math.sin(spread) * len, tipY + sign * Math.cos(spread) * len)
      ctx.moveTo(cx, tipY)
      ctx.lineTo(cx + Math.sin(spread) * len, tipY + sign * Math.cos(spread) * len)
      ctx.stroke()
    }
  }
}
