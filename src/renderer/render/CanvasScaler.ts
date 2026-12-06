/**
 * 跟踪画布的 CSS 尺寸与 devicePixelRatio 变化。
 * DPR 用 matchMedia 监听（缩放、跨屏移动都会触发），尺寸用 ResizeObserver。
 */
export class CanvasScaler {
  private observer: ResizeObserver | null = null
  private media: MediaQueryList | null = null
  private width = 0
  private height = 0
  private ratio = 0

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onResize: (width: number, height: number, dpr: number) => void
  ) {}

  start(): void {
    this.observer = new ResizeObserver(() => this.measure())
    this.observer.observe(this.canvas)
    window.addEventListener('resize', this.handleWindowResize)
    this.watchDpr()
    this.measure()
  }

  stop(): void {
    this.observer?.disconnect()
    this.observer = null
    window.removeEventListener('resize', this.handleWindowResize)
    this.media?.removeEventListener('change', this.handleDprChange)
    this.media = null
  }

  private watchDpr(): void {
    this.media?.removeEventListener('change', this.handleDprChange)
    this.media = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
    this.media.addEventListener('change', this.handleDprChange)
  }

  private readonly handleDprChange = (): void => {
    this.watchDpr()
    this.measure()
  }

  private readonly handleWindowResize = (): void => {
    this.measure()
  }

  private measure(): void {
    const width = this.canvas.clientWidth
    const height = this.canvas.clientHeight
    const dpr = window.devicePixelRatio || 1
    if (width === this.width && height === this.height && dpr === this.ratio) return
    this.width = width
    this.height = height
    this.ratio = dpr
    this.onResize(width, height, dpr)
  }
}
