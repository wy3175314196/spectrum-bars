import type { ShapePainter } from './ShapeContext'
import { stepHeightFor } from './utils'

/**
 * 方格形态：数字均衡器质感，顶端格子高亮像 LED 峰值灯，底部更暗形成逐级点亮
 */
export const paintBlocks: ShapePainter = c => {
  const { ctx, halfs, n, x, edgeAlpha, barWidth, centerY, mirrored, intensity, colorAt, pitch } = c
  // 方格：数字均衡器质感。
  // 强化点：顶端格子高亮（像 LED 电平表的峰值灯），
  // 底部格子更暗，形成"逐级点亮"的层次。
  const cell = Math.max(2, pitch * 0.82)
  for (let i = 0; i < n; i++) {
    const half = halfs[i]
    if (half < 1) continue
    // 单侧模式下总高度只有一半，格子数也要按总高度算，
    // 否则格子会被拉长成一整根柱子，失去电平表的质感。
    const total = mirrored ? half * 2 : half
    const rows = Math.max(1, Math.round(total / 6))
    const color = colorAt(i)
    const alpha = edgeAlpha[i]
    const left = x[i] + (barWidth - cell) / 2
    for (let r = 0; r < rows; r++) {
      const stepH = total / rows
      const yTop = centerY - half + r * stepH
      const h = Math.max(1, stepH - 2)
      const isTip = r === 0 || (mirrored && r === rows - 1)
      // 越靠两端越亮，中间略暗，形成电平表的层次
      const fromEdge = Math.min(r, rows - 1 - r) / Math.max(1, rows - 1)
      ctx.globalAlpha = alpha * (0.45 + fromEdge * 0.55)
      ctx.fillStyle = isTip ? '#ffffff' : color
      ctx.fillRect(left, yTop, cell, h)
    }
    // 峰值灯：顶端一个额外亮块
    if (rows > 1 && intensity > 0.1) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = alpha * 0.85 * intensity
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(left, centerY - half, cell, Math.max(2, stepHeightFor(half, rows)))
      if (mirrored) {
        ctx.fillRect(
          left,
          centerY + half - Math.max(2, stepHeightFor(half, rows)),
          cell,
          Math.max(2, stepHeightFor(half, rows))
        )
      }
      ctx.restore()
    }
  }
}
