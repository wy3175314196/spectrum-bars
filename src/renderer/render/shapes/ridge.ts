import type { ShapePainter } from './ShapeContext'

/**
 * 山脊形态：柱顶连成起伏的实心山脉，整体感强。
 */
export const paintRidge: ShapePainter = c => {
  const ctx = c.ctx
  const { halfs, n, x, barWidth, centerY, mirrored, intensity, outline, colorAt } = c
  const color = colorAt(0)
  const fill = true

  if (n === 0) return
  const cx = (i: number): number => x[i] + barWidth / 2
  ctx.beginPath()
  ctx.moveTo(cx(0), centerY - halfs[0])
  for (let i = 1; i < n; i++) {
    // 用中点做二次曲线，轮廓比折线柔和，又保留频段起伏
    const px = (cx(i - 1) + cx(i)) / 2
    const py = (centerY - halfs[i - 1] + (centerY - halfs[i])) / 2
    ctx.quadraticCurveTo(cx(i - 1), centerY - halfs[i - 1], px, py)
  }
  ctx.lineTo(cx(n - 1), centerY - halfs[n - 1])
  ctx.lineTo(cx(n - 1), centerY)
  ctx.lineTo(cx(0), centerY)
  ctx.closePath()

  if (fill) {
    ctx.fillStyle = color
    ctx.fill()
  }
  if (outline || !fill) {
    ctx.save()
    ctx.lineJoin = 'round'
    ctx.lineWidth = 1.4 + intensity * 1.2
    ctx.strokeStyle = color
    ctx.stroke()
    ctx.restore()
  }

  // 镜像：把整条轮廓沿中线翻一份，形成对称山形
  if (mirrored) {
    ctx.save()
    ctx.translate(0, centerY * 2)
    ctx.scale(1, -1)
    ctx.beginPath()
    ctx.moveTo(cx(0), centerY - halfs[0])
    for (let i = 1; i < n; i++) {
      const px = (cx(i - 1) + cx(i)) / 2
      const py = (centerY - halfs[i - 1] + (centerY - halfs[i])) / 2
      ctx.quadraticCurveTo(cx(i - 1), centerY - halfs[i - 1], px, py)
    }
    ctx.lineTo(cx(n - 1), centerY - halfs[n - 1])
    ctx.lineTo(cx(n - 1), centerY)
    ctx.lineTo(cx(0), centerY)
    ctx.closePath()
    if (fill) {
      ctx.fillStyle = color
      ctx.fill()
    }
    if (outline || !fill) ctx.stroke()
    ctx.restore()
  }
}
