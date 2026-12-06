import type { ShapePainter } from './ShapeContext'

/**
 * 声波线形态：平滑闭合曲线 + 多层发光描边 + 半透明填充。
 * 填充让曲线有「体积」，发光让它像霓虹管。
 */
export const paintLine: ShapePainter = c => {
  const { ctx, halfs, n, x, barWidth, centerY, colors, ends, fallback, useSpectrumColor, intensity } = c
  // 声波线：平滑闭合曲线 + 多层发光描边 + 半透明填充。
  // 填充让曲线有"体积"，发光让它像霓虹管。
  const stroke = useSpectrumColor && colors ? ends.last : fallback
  const lineColor = typeof stroke === 'string' ? stroke : ends.last
  const buildPath = (offset: number): void => {
    ctx.beginPath()
    for (let i = 0; i < n; i++) {
      const px = x[i] + barWidth / 2
      const py = centerY - halfs[i]
      if (i === 0) ctx.moveTo(px, py)
      else {
        const prevX = x[i - 1] + barWidth / 2
        const midX = (prevX + px) / 2
        ctx.quadraticCurveTo(prevX, centerY - halfs[i - 1], midX, (centerY - halfs[i - 1] + py) / 2)
      }
    }
    void offset
  }

  // 填充：曲线与中线之间。透明度压得很低，
  // 只为给曲线一点"体积感"，不能盖住上层的发光描边。
  ctx.globalAlpha = 0.07 * intensity
  ctx.fillStyle = lineColor
  ctx.beginPath()
  ctx.moveTo(x[0] + barWidth / 2, centerY)
  for (let i = 0; i < n; i++) ctx.lineTo(x[i] + barWidth / 2, centerY - halfs[i])
  ctx.lineTo(x[n - 1] + barWidth / 2, centerY)
  ctx.closePath()
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(x[0] + barWidth / 2, centerY)
  for (let i = 0; i < n; i++) ctx.lineTo(x[i] + barWidth / 2, centerY + halfs[i])
  ctx.lineTo(x[n - 1] + barWidth / 2, centerY)
  ctx.closePath()
  ctx.fill()
  ctx.globalAlpha = 1

  // 多层描边发光
  const baseWidth = Math.max(1.4, barWidth * 0.42)
  const layers = [
    { w: baseWidth * 5, a: 0.07 * intensity },
    { w: baseWidth * 2.6, a: 0.16 * intensity },
    { w: baseWidth, a: 0.95 }
  ]
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  for (const layer of layers) {
    ctx.save()
    ctx.globalCompositeOperation = layer.a < 0.5 ? 'lighter' : 'source-over'
    ctx.strokeStyle = lineColor
    ctx.globalAlpha = layer.a
    ctx.lineWidth = layer.w
    buildPath(0)
    ctx.stroke()
    // 下半镜像
    ctx.beginPath()
    for (let i = 0; i < n; i++) {
      const px = x[i] + barWidth / 2
      const py = centerY + halfs[i]
      if (i === 0) ctx.moveTo(px, py)
      else {
        const prevX = x[i - 1] + barWidth / 2
        const midX = (prevX + px) / 2
        ctx.quadraticCurveTo(prevX, centerY + halfs[i - 1], midX, (centerY + halfs[i - 1] + py) / 2)
      }
    }
    ctx.stroke()
    ctx.restore()
  }
}
