import type { ShapePainter } from './ShapeContext'
import { fract, TAU } from './utils'

/** 方向数组提为模块常量：柱循环里每根柱新建一个数组就是每帧上千个短命对象 */
const DIRS_MIRRORED = [1, -1] as const
const DIRS_SINGLE = [1] as const

/**
 * 云团形态：用确定性散点堆出体积感，像一团频谱形状的烟。
 * 点位用「频段序号 + 槽位」的确定性哈希，不能每帧取随机数，
 * 否则整团点会逐帧乱跳，看起来像噪点。
 */
export const paintCloud: ShapePainter = c => {
  const { ctx, halfs, n, x, levels, barWidth, centerY, mirrored, colorAt } = c
  const color = colorAt(0)

  ctx.fillStyle = color
  const SLOTS = 6
  const dirs = mirrored ? DIRS_MIRRORED : DIRS_SINGLE
  for (let i = 0; i < n; i++) {
    const half = halfs[i]
    if (half < 1) continue
    const cx = x[i] + barWidth / 2
    // 点数随能量增长：至少 1 个，最多 SLOTS 个
    const count = Math.max(1, Math.round(levels[i] * SLOTS))
    const spreadX = barWidth * 1.6 + half * 0.18
    for (let s = 0; s < count; s++) {
      // 确定性伪随机：同一槽位每帧位置一致
      const h1 = fract(Math.sin((i + 1) * 12.9898 + (s + 1) * 78.233) * 43758.5453)
      const h2 = fract(Math.sin((i + 1) * 39.3468 + (s + 1) * 11.135) * 24634.6345)
      const ox = (h1 - 0.5) * 2 * spreadX
      const oy = (h2 - 0.5) * half * 0.55
      const r = 0.7 + levels[i] * 1.8 * (0.6 + h2 * 0.8)
      for (const dir of dirs) {
        ctx.beginPath()
        ctx.arc(cx + ox, centerY - dir * half + oy, r, 0, TAU)
        ctx.fill()
      }
    }
  }
}
