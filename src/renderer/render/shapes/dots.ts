import type { ShapePainter } from './ShapeContext'
import { TAU } from './utils'

/** 画一枚光点：外光晕 + 主点 + 内芯高光。提出来是为了不在柱循环里新建闭包 */
function drawDot(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  alpha: number,
  color: string | CanvasGradient,
  intensity: number
): void {
  // 外光晕
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = alpha * 0.3 * intensity
  ctx.beginPath()
  ctx.arc(cx, cy, r * 2.8, 0, TAU)
  ctx.fill()
  ctx.restore()
  // 主点
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, TAU)
  ctx.fill()
  // 内芯高光
  ctx.globalAlpha = alpha * 0.9
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.arc(cx - r * 0.25, cy - r * 0.25, r * 0.32, 0, TAU)
  ctx.fill()
}

/**
 * 光点形态：上下两枚圆点 + 光晕 + 到中心的细连线。
 * 连线让点阵有「频谱轮廓」的骨架，不再是一盘散沙。
 *
 * 抽成独立模块的理由：形态绘制是纯绘制逻辑，依赖全在 ShapeContext 里，
 * 放在 1500 行的渲染器里既难读也难单独验证。
 */
export const paintDots: ShapePainter = c => {
  const { ctx, halfs, n, x, edgeAlpha, barWidth, centerY, mirrored, intensity, colorAt } = c
  // 光点：上下两枚圆点 + 光晕 + 到中心的细连线。
  // 连线让点阵有"频谱轮廓"的骨架，不再是一盘散沙。
  for (let i = 0; i < n; i++) {
    const half = halfs[i]
    if (half < 1) continue
    const cx = x[i] + barWidth / 2
    const r = Math.max(2, Math.min(barWidth * 0.9, 2 + half * 0.22))
    const color = colorAt(i)
    const alpha = Math.min(1, edgeAlpha[i] * 1.15)

    // 到中心的连线
    ctx.globalAlpha = alpha * 0.35
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(1, barWidth * 0.18)
    ctx.beginPath()
    ctx.moveTo(cx, centerY - half)
    ctx.lineTo(cx, centerY - half * 0.15)
    if (mirrored) {
      ctx.moveTo(cx, centerY + half)
      ctx.lineTo(cx, centerY + half * 0.15)
    }
    ctx.stroke()

    ctx.globalAlpha = alpha
    ctx.fillStyle = color
    drawDot(ctx, cx, centerY - half, r, alpha, color, intensity)
    if (mirrored) drawDot(ctx, cx, centerY + half, r, alpha, color, intensity)
  }
}
