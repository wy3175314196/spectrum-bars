import { shade } from '../Effects'
import type { ShapePainter } from './ShapeContext'
import { TAU } from './utils'

/**
 * 立体柱形态：等轴测顶面与侧面，带真实厚度感
 */
export const paintStereo: ShapePainter = c => {
  const {
    ctx,
    halfs,
    n,
    x,
    edgeAlpha,
    barWidth,
    radius,
    centerY,
    mirrored,
    intensity,
    ends,
    barStyle,
    colorAt,
    barPath
  } = c
  // 立体柱：等轴测投影，每根柱由前面、顶面、右侧面三块组成。
  // 深度方向固定朝右上，形成"一排柱子立在桌面上"的观感。
  // 深度不能直接跟着柱宽走：柱宽 2~4px 时算出的厚度不足 2px，立体感会消失，
  // 所以用更大的比例并设下限，保证细柱也有明显厚度。
  const depth = Math.max(7, barWidth * 1.15)
  const dx = depth * 0.68
  const dy = -depth * 0.55
  // 深度朝右上，"远处"在右上；相邻柱会重叠，所以从右往左画，
  // 让左侧（更近）的柱子盖住右侧柱子，遮挡关系才正确。
  for (let i = n - 1; i >= 0; i--) {
    const half = halfs[i]
    if (half < 1) continue
    const alpha = edgeAlpha[i]
    const bx = x[i]
    const topY = centerY - half
    const bottomY = mirrored ? centerY + half : centerY
    const faceH = mirrored ? half * 2 : half
    const base = colorAt(i)
    // 立体柱的顶面/侧面要用 shade() 做明暗变化，必须拿到字符串色；
    // 横向渐变对象没法参与运算，用末端色近似。但正面保留 base 本身。
    const solid = typeof base === 'string' ? base : ends.last

    ctx.globalAlpha = alpha
    // 底面影子：压暗的窄条，把柱子"钉"在桌面上。
    // 单侧模式下没有"底面"，跳过。
    if (mirrored) {
      ctx.fillStyle = shade(solid, 0.3)
      ctx.beginPath()
      ctx.ellipse(
        bx + barWidth / 2 + dx * 0.3,
        bottomY + dy * 0.25,
        barWidth * 1.1,
        barWidth * 0.34,
        0,
        0,
        TAU
      )
      ctx.fill()
    }
    // 前面：直接用 base，横向渐变在这里生效
    ctx.fillStyle = base
    barPath(ctx, bx, topY, barWidth, faceH, radius, barStyle)
    ctx.fill()
    // 顶面：向右上偏移的平行四边形，提亮表示受光
    ctx.fillStyle = shade(solid, 1.45)
    ctx.beginPath()
    ctx.moveTo(bx, topY)
    ctx.lineTo(bx + dx, topY + dy)
    ctx.lineTo(bx + dx + barWidth, topY + dy)
    ctx.lineTo(bx + barWidth, topY)
    ctx.closePath()
    ctx.fill()
    // 右侧面：压暗表示背光
    ctx.fillStyle = shade(solid, 0.62)
    ctx.beginPath()
    ctx.moveTo(bx + barWidth, topY)
    ctx.lineTo(bx + barWidth + dx, topY + dy)
    ctx.lineTo(bx + barWidth + dx, bottomY + dy)
    ctx.lineTo(bx + barWidth, bottomY)
    ctx.closePath()
    ctx.fill()
    // 顶棱高光：一条亮线勾出受光边，立体感的关键
    if (intensity > 0.05) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = alpha * 0.7 * intensity
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(bx, topY)
      ctx.lineTo(bx + dx, topY + dy)
      ctx.lineTo(bx + dx + barWidth, topY + dy)
      ctx.stroke()
      ctx.restore()
    }
  }
}
