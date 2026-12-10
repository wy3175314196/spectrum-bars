/**
 * 整体柔光层：把已经画好的画面缩小、模糊，再以相加混合叠回去。
 *
 * 为什么不在每个图元上做模糊：
 *   ctx.filter 的 blur 作用在**单次绘制**上。逐柱调用等于每帧做几百次模糊，
 *   帧率会直接崩掉（这是项目里已经踩过的坑）。
 *   这里整帧只做一次，而且先缩到 1/4 —— 像素量降到 1/16，模糊代价随之变低；
 *   柔光本来就是低频信息，不需要高分辨率，缩小再放大反而让光晕更顺滑。
 *
 * 与逐柱辉光（bloom）的分工：
 *   bloom 是「每根柱子自己的小光圈」，拼起来仍是硬边图形；
 *   这一层是「整幅画面的光晕」，柱子之间互相晕染，才是发光体的观感。
 */

/** 缩小比例：越小越省，但太小会让光晕失去形状 */
const SCALE = 0.25

export interface GlowOptions {
  /** 画布 CSS 宽高 */
  width: number
  height: number
  /** 扩散半径倍率 */
  size: number
  /** 叠加亮度 0..1 */
  strength: number
}

export class GlowLayer {
  private canvas: HTMLCanvasElement | null = null
  private ctx: CanvasRenderingContext2D | null = null

  /**
   * 把 source（主画布）模糊后叠到 target 上。
   *
   * 注意顺序：先读 source 画进离屏，再往 target 上叠 ——
   * 反过来会把已经叠过的光再算一遍，光晕逐帧累积直到整屏发白。
   */
  apply(target: CanvasRenderingContext2D, source: HTMLCanvasElement, o: GlowOptions): void {
    if (o.strength <= 0.02 || source.width === 0 || source.height === 0) return
    const sw = Math.max(1, Math.round(source.width * SCALE))
    const sh = Math.max(1, Math.round(source.height * SCALE))
    if (!this.ensure(sw, sh)) return
    const sctx = this.ctx
    const canvas = this.canvas
    if (!sctx || !canvas) return

    sctx.setTransform(1, 0, 0, 1, 0, 0)
    sctx.clearRect(0, 0, sw, sh)
    // 模糊半径按缩小后的像素算：7px 在 1/4 画布上相当于全尺寸的 28px
    sctx.filter = `blur(${Math.max(1, 7 * o.size).toFixed(1)}px)`
    sctx.drawImage(source, 0, 0, sw, sh)
    sctx.filter = 'none'

    target.save()
    target.globalCompositeOperation = 'lighter'
    target.globalAlpha = Math.min(1, o.strength)
    target.imageSmoothingEnabled = true
    // 柔光是低频信息，放大四倍时用不着高质量重采样：
    // 'high' 会走更贵的高阶滤波，在 1080p 下每帧约两百万像素
    target.imageSmoothingQuality = 'medium'
    target.drawImage(canvas, 0, 0, o.width, o.height)
    target.restore()
  }

  /** 释放离屏画布；预览器卸载时调用，避免离屏缓冲只能等 GC */
  dispose(): void {
    this.canvas = null
    this.ctx = null
  }

  /** 尺寸变化时重建离屏画布；创建失败（无 DOM 环境）时返回 false */
  private ensure(w: number, h: number): boolean {
    if (typeof document === 'undefined') return false
    if (!this.canvas) {
      const created = document.createElement('canvas')
      const ctx = created.getContext('2d')
      if (!ctx) return false
      this.canvas = created
      this.ctx = ctx
    }
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }
    return true
  }
}
