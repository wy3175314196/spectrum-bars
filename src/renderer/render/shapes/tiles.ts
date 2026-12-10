import type { ShapePainter } from './ShapeContext'

/**
 * 点阵屏形态：每根柱是一列方格，点亮格数跟着能量走，
 * 顶端再留两格「没点亮的暗格」，像 LED 电平表。
 *
 * 与方格（blocks）的区别：方格是把一根柱切成几段一起亮，
 * 这里是一格一格逐级点亮，暗格也在，暗下去才看得出「还剩多少余量」。
 */
export const paintTiles: ShapePainter = c => {
  const { ctx, halfs, n, x, edgeAlpha, barWidth, centerY, mirrored, intensity, colorAt, pitch } = c
  const cell = Math.max(3, Math.min(barWidth, pitch * 0.8))
  const gap = Math.max(1, cell * 0.28)
  const step = cell + gap
  /** 顶端留几格暗格：太多会盖住柱子，太少看不出电平表 */
  const GHOST_ROWS = 2

  for (let i = 0; i < n; i++) {
    const alpha = edgeAlpha[i]
    const color = colorAt(i)
    const lit = Math.round(halfs[i] / step)
    const rows = lit + GHOST_ROWS
    const left = x[i] + (barWidth - cell) / 2
    for (let r = 0; r < rows; r++) {
      const on = r < lit
      // 越靠基线越暗，最上面那格是「峰值灯」
      const fade = on ? 0.35 + 0.65 * (lit > 1 ? r / (lit - 1) : 1) : 0.08
      ctx.globalAlpha = alpha * fade
      ctx.fillStyle = on && r === lit - 1 && intensity > 0.1 ? '#ffffff' : color
      ctx.fillRect(left, centerY - (r + 1) * step, cell, cell)
      if (mirrored) ctx.fillRect(left, centerY + r * step + gap, cell, cell)
    }
  }
}
