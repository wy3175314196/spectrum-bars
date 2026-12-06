import type { GradientColors } from '../../shared/settings'

/**
 * 贯穿整张画布的横向线性渐变。
 *
 * 色标数量可变（2..8）：先在两端各留出渐隐带，剩余区间内把用户色标均布。
 * 色标位置跟随边缘渐隐带，保证颜色过渡与高度/透明度衰减对齐。
 */
export class Gradient {
  private current: CanvasGradient | null = null

  rebuild(ctx: CanvasRenderingContext2D, width: number, edgeFade: number, colors: GradientColors): void {
    const band = Math.min(0.49, Math.max(edgeFade, 0.02))
    const gradient = ctx.createLinearGradient(0, 0, width, 0)
    gradient.addColorStop(0, colors.edge)

    const stops = colors.stops
    const n = stops.length
    if (n === 0) return
    if (n === 1) {
      gradient.addColorStop(band, stops[0])
      gradient.addColorStop(1 - band, stops[0])
    } else {
      const span = 1 - band * 2
      for (let i = 0; i < n; i++) {
        gradient.addColorStop(band + (span * i) / (n - 1), stops[i])
      }
    }
    gradient.addColorStop(1, colors.edge)
    this.current = gradient
  }

  get value(): CanvasGradient | null {
    return this.current
  }
}
