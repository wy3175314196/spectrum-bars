import type { ShapePainter } from './ShapeContext'

/**
 * 声波面：把柱顶连成一条平滑曲线，再向下填充成一整片发光的面。
 *
 * 与「声波线」的区别：line 只描边（线），这里填充（面）。
 * 面特别适合当叠加层 —— 柱体从一片光里长出来，层次比单画柱子丰富得多。
 */
export const paintArea: ShapePainter = c => {
  const { ctx, halfs, n, x, barWidth, centerY, mirrored, fallback, intensity } = c
  if (n < 2) return

  const cx = (i: number): number => x[i] + barWidth / 2

  /** sign = -1 向上，+1 向下（镜像时两个方向都画） */
  const buildPath = (sign: number): void => {
    ctx.beginPath()
    ctx.moveTo(cx(0), centerY)
    ctx.lineTo(cx(0), centerY + sign * halfs[0])
    for (let i = 1; i < n; i++) {
      const px = cx(i - 1)
      const py = centerY + sign * halfs[i - 1]
      const qx = cx(i)
      const qy = centerY + sign * halfs[i]
      // 用相邻中点做控制点：折线会被磨圆，曲线才有"面"的柔和感
      ctx.quadraticCurveTo(px, py, (px + qx) / 2, (py + qy) / 2)
    }
    ctx.lineTo(cx(n - 1), centerY + sign * halfs[n - 1])
    ctx.lineTo(cx(n - 1), centerY)
    ctx.closePath()
  }

  const signs = mirrored ? [-1, 1] : [-1]

  // 主体：横向渐变填充。渐变本身已经带了边缘渐隐，不必再逐柱乘 alpha。
  for (const sign of signs) {
    ctx.globalAlpha = 0.16 + 0.34 * intensity
    ctx.fillStyle = fallback
    buildPath(sign)
    ctx.fill()
  }

  // 顶边亮线：让面的轮廓从填充里跳出来
  ctx.lineJoin = 'round'
  for (const sign of signs) {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = 0.2 * intensity
    ctx.strokeStyle = fallback
    ctx.lineWidth = Math.max(4, barWidth * 1.6)
    buildPath(sign)
    ctx.stroke()
    ctx.restore()

    ctx.globalAlpha = 0.9
    ctx.strokeStyle = fallback
    ctx.lineWidth = Math.max(1.2, barWidth * 0.4)
    buildPath(sign)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}
