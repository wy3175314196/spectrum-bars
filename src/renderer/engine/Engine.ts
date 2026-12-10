import type { AppSettings } from '../../shared/settings'
import type { EngineStatus } from '../../shared/status'
import { AudioGraph } from '../capture/AudioGraph'
import type { CaptureProvider } from '../capture/CaptureProvider'
import { CaptureSupervisor } from '../capture/CaptureSupervisor'
import { DeviceWatcher } from '../capture/DeviceWatcher'
import { EnergyDetector } from '../processor/EnergyDetector'
import { SpectrumProcessor } from '../processor/SpectrumProcessor'
import { CanvasScaler } from '../render/CanvasScaler'
import { SpectrumRenderer } from '../render/SpectrumRenderer'
import type { SettingsStore } from '../state/settingsStore'
import { FrameScheduler } from './FrameScheduler'
import { FrameStats } from './FrameStats'
import { ObjectPool } from './ObjectPool'

export interface EngineOptions {
  canvas: HTMLCanvasElement
  store: SettingsStore
  provider: CaptureProvider
  onStatus: (status: EngineStatus) => void
  /** 每秒输出一次峰值，便于脱离界面验证链路 */
  debug?: boolean
}

/**
 * 编排层：唯一同时认识采集、处理、渲染三层的类。
 * 帧循环是一条直线：读频点 → 折算柱高 → 画一帧，三层之间只传类型化数组。
 */
export class Engine {
  private readonly pool = new ObjectPool()
  private readonly graph = new AudioGraph()
  private readonly processor = new SpectrumProcessor()
  private readonly energy = new EnergyDetector()
  private readonly renderer: SpectrumRenderer
  private readonly scaler: CanvasScaler
  private readonly stats = new FrameStats()
  private readonly scheduler: FrameScheduler
  private readonly supervisor: CaptureSupervisor
  private readonly watcher: DeviceWatcher
  private readonly unsubscribeStore: () => void
  private readonly unsubscribePower: () => void
  private readonly onStatus: (status: EngineStatus) => void
  private readonly debug: boolean
  private readonly store: SettingsStore

  private settings: AppSettings
  private bins: Uint8Array<ArrayBuffer>
  private silent: Uint8Array<ArrayBuffer>
  private levels: Float32Array<ArrayBuffer>
  private count = 0
  private last = 0
  private sinceDebug = 0
  private lastStateKey = ''
  private disposed = false

  constructor(options: EngineOptions) {
    this.onStatus = options.onStatus
    this.debug = options.debug === true
    this.store = options.store
    this.settings = options.store.get()

    this.renderer = new SpectrumRenderer(options.canvas)
    this.scaler = new CanvasScaler(options.canvas, (width, height, dpr) => this.resize(width, height, dpr))
    this.scheduler = new FrameScheduler({
      fpsLimit: this.settings.system.fpsLimit,
      onFrame: now => this.frame(now, true),
      onIdleFrame: now => this.frame(now, false)
    })
    this.supervisor = new CaptureSupervisor(this.graph, options.provider, () => this.emit())
    this.watcher = new DeviceWatcher(() => {
      void this.supervisor.handleDeviceChange()
    })

    this.graph.setFftSize(this.settings.audio.fftSize)
    this.bins = this.pool.acquireU8(this.graph.binCount)
    this.silent = this.pool.acquireU8(this.graph.binCount)
    this.silent.fill(0)
    this.levels = this.pool.acquireF32(1)
    this.renderer.applyAppearance(this.settings.appearance)
    this.renderer.setContentScale(this.settings.system.fillRatio)
    this.configureProcessor()

    this.unsubscribeStore = options.store.subscribe(() => this.applySettings(options.store.get()))
    this.unsubscribePower = window.spectrum.system.onPowerResume(() => {
      void this.supervisor.restart('系统已从睡眠中恢复')
    })
  }

  async start(): Promise<void> {
    this.last = performance.now()
    this.scaler.start()
    this.scheduler.start()
    this.watcher.start()

    await this.supervisor.refreshSources()
    const selected = this.settings.audio.inputSourceId
    if (selected !== null && !this.supervisor.status().sources.some(source => source.id === selected)) {
      console.warn(`[spectrum] 已保存的输入源不存在，改回系统默认输出：${selected}`)
      void this.store.patch({ audio: { inputSourceId: null } })
    }
    await this.supervisor.start()
  }

  /** 用户点击后重试（权限、手势、错误状态） */
  requestStart(): void {
    void this.supervisor.start()
  }

  dispose(): void {
    this.disposed = true
    this.scheduler.stop()
    this.scaler.stop()
    this.watcher.stop()
    this.unsubscribeStore()
    this.unsubscribePower()
    // 先等采集会话关完再关 AudioContext：worklet 节点还连着时上下文先关会抛错
    void this.supervisor.dispose().finally(() => void this.graph.dispose())
    this.pool.clear()
  }

  private frame(now: number, render: boolean): void {
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000))
    const dtMs = now - this.last || 0
    this.last = now

    // 帧统计与自动降级：只统计真正渲染的帧，隐藏时不降级
    if (render && dtMs > 0) {
      const changed = this.stats.step(now, dtMs, this.settings.system.autoDegrade)
      if (changed) {
        this.renderer.setQuality(this.stats.quality)
        this.emit()
      }
    }

    const live = this.graph.readBins(this.bins)
    this.processor.process(live ? this.bins : this.silent, dt, this.levels)
    // 情绪强度驱动特效：嗨的段落更炫，安静的段落更平缓
    this.energy.step(this.levels, this.count, dt)
    // onset 只在当前帧有效，必须逐帧统计；放在每秒一次的日志里会漏掉绝大部分
    if (this.energy.onset) this.onsetCount++
    this.watchHealth(dt, live)
    if (render) {
      this.renderer.render(
        this.levels,
        this.count,
        dt,
        this.energy.value,
        this.energy.onset,
        this.energy.beat
      )
    }
  }

  /** 每秒输出一次链路指标（仅在 debug 模式），不再对静音做用户提示 */
  /**
   * 长期驻留的内存观测。
   *
   * 桌面部件会连续挂着几天，Electron 的堆增长是慢性问题，
   * 只有定时打点才看得出"是不是在涨"。用 Chrome 的 performance.memory
   * （Electron 里可用），拿不到就跳过。
   */
  private logMemory(): void {
    const mem = (
      performance as Performance & { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }
    ).memory
    if (!mem) return
    const mb = (v: number): string => (v / 1024 / 1024).toFixed(1)
    console.info(
      `[memory] used=${mb(mem.usedJSHeapSize)}MB total=${mb(mem.totalJSHeapSize)}MB ` +
        `particles=${this.renderer.particleCount}`
    )
  }

  private watchHealth(dt: number, live: boolean): void {
    if (!this.debug) return
    this.sinceDebug += dt
    if (this.sinceDebug < 1) return
    this.sinceDebug = 0
    // 每 30 秒打一次内存，和每秒一次的链路指标分开，避免日志被刷屏
    this.memoryTick++
    if (this.memoryTick >= 30) {
      this.memoryTick = 0
      this.logMemory()
    }
    let peak = 0
    let rawPeak = 0
    for (let i = 0; i < this.count; i++) {
      const value = this.levels[i]
      if (value > peak) peak = value
    }
    for (let i = 0; i < this.bins.length; i++) {
      const value = this.bins[i]
      if (value > rawPeak) rawPeak = value
    }
    // 同时打印 FFT 原始字节峰值与过完噪声门后的柱高：
    // 前者非零而后者为零 => 门在起作用；两者都非零 => 真的有声音进来到链路里
    const k = this.renderer.particleKinds
    console.info(
      `[spectrum] provider=${this.supervisor.status().providerId} live=${live} bars=${this.count} ` +
        `fftPeak=${rawPeak} peak=${peak.toFixed(3)} mood=${this.energy.value.toFixed(2)} onsets=${this.onsetCount} ` +
        `fps=${this.stats.currentFps} p95=${this.stats.frameTimeP95}ms q=${this.stats.quality} ` +
        `pcm=${this.graph.pcmBacklog} ` +
        `p=[amb ${k.ambient} bass ${k.bass} mid ${k.mid} treb ${k.treble} burst ${k.burst}]`
    )
  }

  /** 累计检测到的节拍数，仅用于 debug 日志确认脉冲在触发 */
  private onsetCount = 0
  /** 内存日志计数：每 30 秒打一次 */
  private memoryTick = 0

  private resize(width: number, height: number, dpr: number): void {
    this.renderer.resize(width, height, dpr)
    this.syncBarCount()
    this.configureProcessor()
  }

  private applySettings(next: AppSettings): void {
    const previous = this.settings
    this.settings = next
    if (next.audio.fftSize !== previous.audio.fftSize) {
      this.graph.setFftSize(next.audio.fftSize)
      this.pool.releaseU8(this.bins)
      this.pool.releaseU8(this.silent)
      this.bins = this.pool.acquireU8(this.graph.binCount)
      this.silent = this.pool.acquireU8(this.graph.binCount)
      this.silent.fill(0)
    }
    if (next.audio.inputSourceId !== previous.audio.inputSourceId) {
      this.supervisor.selectSource(next.audio.inputSourceId)
    }
    if (next.system.fpsLimit !== previous.system.fpsLimit) {
      this.scheduler.setFpsLimit(next.system.fpsLimit)
    }
    // 占屏比例只缩频谱内容，窗口始终铺满（背景与歌词不跟着缩）
    if (next.system.fillRatio !== previous.system.fillRatio) {
      this.renderer.setContentScale(next.system.fillRatio)
    }
    this.renderer.applyAppearance(next.appearance)
    this.syncBarCount()
    this.configureProcessor()
  }

  private syncBarCount(): void {
    const count = this.renderer.barCount
    if (count === this.count) return
    this.count = count
    this.pool.releaseF32(this.levels)
    this.levels = this.pool.acquireF32(count)
    this.levels.fill(0)
    this.emit()
  }

  private configureProcessor(): void {
    const audio = this.settings.audio
    this.processor.configure({
      barCount: this.count,
      fftSize: audio.fftSize,
      sampleRate: this.graph.sampleRate,
      minFreq: audio.minFreq,
      maxFreq: audio.maxFreq,
      gainDb: audio.gainDb,
      smoothing: audio.smoothing
    })
  }

  private emit(): void {
    if (this.disposed) return
    const status: EngineStatus = {
      ...this.supervisor.status(),
      barCount: this.count,
      fps: this.stats.currentFps,
      frameTimeP95: this.stats.frameTimeP95,
      quality: this.stats.quality,
      degraded: this.stats.isDegraded,
      pcmBacklog: this.graph.pcmBacklog,
      // 用快窗能量：它跟手，适合判断「此刻有没有声音」
      energy: this.energy.fastEnergy
    }
    const key = `${status.state}|${status.message ?? ''}|${status.providerId}`
    if (key !== this.lastStateKey) {
      this.lastStateKey = key
      console.info(
        `[spectrum] 采集状态=${status.state}${status.message ? `（${status.message}）` : ''} 输入源=${status.sources.length} 柱数=${status.barCount}`
      )
    }
    this.onStatus(status)
  }
}
