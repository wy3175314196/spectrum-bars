import { nextFrameTime } from './frameTiming'

export interface FrameSchedulerOptions {
  /** 0 表示不限制 */
  fpsLimit: number
  /** 可见时的完整帧：采集 + 处理 + 绘制 */
  onFrame: (now: number) => void
  /** 隐藏时的低频帧：只采集 + 处理，不绘制 */
  onIdleFrame: (now: number) => void
  idleFps?: number
}

const DEFAULT_IDLE_FPS = 10

/**
 * requestAnimationFrame 驱动的调度器：
 * - 可见时按帧率上限跳帧（上限高于显示器刷新率时等同不限）
 * - 窗口隐藏时 rAF 会停，改用低频定时器保持频谱状态"热着"
 */
export class FrameScheduler {
  private readonly onFrame: (now: number) => void
  private readonly onIdleFrame: (now: number) => void
  private readonly idleInterval: number
  private minInterval = 0
  private lastFrame = 0
  private raf = 0
  private timer: number | null = null
  private running = false

  constructor(options: FrameSchedulerOptions) {
    this.onFrame = options.onFrame
    this.onIdleFrame = options.onIdleFrame
    this.idleInterval = 1000 / (options.idleFps ?? DEFAULT_IDLE_FPS)
    this.setFpsLimit(options.fpsLimit)
  }

  setFpsLimit(fps: number): void {
    this.minInterval = fps > 0 ? 1000 / fps : 0
  }

  start(): void {
    if (this.running) return
    this.running = true
    document.addEventListener('visibilitychange', this.onVisibility)
    if (document.hidden) this.enterIdle()
    else {
      this.lastFrame = performance.now()
      this.raf = requestAnimationFrame(this.loop)
    }
  }

  stop(): void {
    if (!this.running) return
    this.running = false
    document.removeEventListener('visibilitychange', this.onVisibility)
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.leaveIdle()
  }

  private readonly loop = (now: number): void => {
    if (!this.running) return
    this.raf = requestAnimationFrame(this.loop)
    const next = nextFrameTime(now, this.lastFrame, this.minInterval)
    if (next === null) return
    this.lastFrame = next
    this.onFrame(now)
  }

  private readonly onVisibility = (): void => {
    if (!this.running) return
    if (document.hidden) {
      cancelAnimationFrame(this.raf)
      this.raf = 0
      this.enterIdle()
    } else {
      this.leaveIdle()
      this.lastFrame = performance.now()
      this.raf = requestAnimationFrame(this.loop)
    }
  }

  private enterIdle(): void {
    if (this.timer !== null) return
    this.timer = window.setInterval(() => this.onIdleFrame(performance.now()), this.idleInterval)
  }

  private leaveIdle(): void {
    if (this.timer === null) return
    clearInterval(this.timer)
    this.timer = null
  }
}
