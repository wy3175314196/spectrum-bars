import type { AppearanceSettings } from '../../shared/settings'
import { SpectrumRenderer } from '../render/SpectrumRenderer'
import { SyntheticSpectrum } from './syntheticSpectrum'

/**
 * 预览渲染器：把合成信号接到真正的渲染层上。
 *
 * 之所以放在 preview 层而不是 ui 层：分层检查不允许 ui 直接引用 render，
 * 而 SpectrumRenderer 属于 render。这里做一层封装，
 * ui 只依赖 preview，两边都不越界。
 */
/**
 * 预览画布的内部宽度上限（设备像素）。
 *
 * 设置窗口最大化后预览画布会和主窗口差不多大，等于同时渲染两幅全屏频谱。
 * 预览只需要"看得出效果"，内部按上限渲染、再由 CSS 拉伸即可。
 */
const MAX_PREVIEW_WIDTH = 1280

export class PreviewRenderer {
  private readonly renderer: SpectrumRenderer
  private readonly synth = new SyntheticSpectrum()
  private levels = new Float32Array(0)

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new SpectrumRenderer(canvas)
  }

  /** 当前柱数 */
  get barCount(): number {
    return this.renderer.barCount
  }

  /** 套用外观设置（与主窗口同一套参数） */
  applyAppearance(appearance: AppearanceSettings): void {
    this.renderer.applyAppearance(appearance)
  }

  /** 画布尺寸或 DPR 变化时调用 */
  resize(width: number, height: number, dpr: number): void {
    // 超宽时按比例压低 DPR：CSS 尺寸不变，只减少后备缓冲的像素量
    const capped = Math.min(dpr, MAX_PREVIEW_WIDTH / Math.max(1, width))
    this.renderer.resize(width, height, capped)
    this.ensureLevels(this.renderer.barCount)
  }

  /** 推进并绘制一帧 */
  render(dt: number): void {
    const count = this.renderer.barCount
    if (count <= 0) return
    this.ensureLevels(count)
    this.synth.advance(dt)
    const frame = this.synth.sample(count, this.levels)
    this.renderer.render(frame.levels, count, dt, frame.mood, frame.onset, frame.pulse)
  }

  /** 释放离屏画布与缓存；面板卸载时调用 */
  dispose(): void {
    this.renderer.dispose()
  }

  /**
   * 柱数变化时重新分配柱高数组。
   * 只在尺寸变化时发生，不在渲染循环里每帧调用。
   */
  private ensureLevels(count: number): void {
    if (this.levels.length >= count) return
    this.levels = new Float32Array(count)
  }
}
