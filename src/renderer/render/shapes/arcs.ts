import type { ShapePainter } from './ShapeContext'
import { TAU } from './utils'

/** 一圈取多少个采样点：太少会看出折线，太多只是白费开销 */
const SEGMENTS = 96
/** 最多几圈环 */
const MAX_RINGS = 6

/**
 * 同心弧：几圈会呼吸的环，每圈取频谱的一段铺满一圈。
 *
 * 做法是「环 k 用第 k 段频段」：内圈是低频、外圈是高频，
 * 每一圈的半径沿角度按该频段的能量起伏 —— 于是整圈是一条起伏的波，
 * 叠起来就是水面的涟漪。
 *
 * 早先的写法是「每组频段画一段圆弧」，结果每段半径都不同，
 * 零散的弧散成螺旋，完全不成环。这里改成整圈闭合的波。
 */
export const paintArcs: ShapePainter = c => {
  const { ctx, levels, n, ends, colorAt, useSpectrumColor, cssWidth, cssHeight, intensity } = c
  if (n < 4) return

  const cx = cssWidth / 2
  const cy = cssHeight / 2
  const short = Math.min(cssWidth, cssHeight)
  const base = short * 0.13
  const span = short * 0.28
  const rings = Math.min(MAX_RINGS, Math.max(2, Math.floor(n / 40)))
  const ringGap = span / rings
  const amp = ringGap * 0.85
  const lineWidth = Math.max(1.6, short * 0.004)

  ctx.lineJoin = 'round'
  for (let k = 0; k < rings; k++) {
    const from = Math.floor((k / rings) * n)
    const to = Math.max(from + 1, Math.floor(((k + 1) / rings) * n))
    const span2 = to - from
    const r0 = base + k * ringGap
    const mid = Math.floor((from + to) / 2)
    const color = useSpectrumColor ? colorAt(mid) : ends.last

    const build = (): void => {
      ctx.beginPath()
      for (let j = 0; j <= SEGMENTS; j++) {
        const t = j / SEGMENTS
        // 首尾相接：最后一格回到第一格，环才是闭合的
        const idx = from + (Math.floor(t * span2) % span2)
        const angle = t * TAU - Math.PI / 2
        const r = r0 + levels[idx] * amp
        const px = cx + Math.cos(angle) * r
        const py = cy + Math.sin(angle) * r
        if (j === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
    }

    // 外发光：宽而淡的一层，让环有厚度
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = 0.16 * intensity
    ctx.strokeStyle = typeof color === 'string' ? color : ends.last
    ctx.lineWidth = lineWidth * 4
    build()
    ctx.stroke()
    ctx.restore()

    ctx.globalAlpha = 0.92
    ctx.strokeStyle = color
    ctx.lineWidth = lineWidth
    build()
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}
