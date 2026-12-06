import { MAX_DECIBELS, MIN_DECIBELS } from '../../shared/constants'
import { readPcmBacklog } from './captureMetrics'

/**
 * 持有 AudioContext 与固定的分析链路：
 *   源节点 → AnalyserNode → Gain(0) → destination
 * 末端接 destination 是为了保证节点图被驱动；增益为 0 保证绝不外放。
 */
export class AudioGraph {
  private ctx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private sink: GainNode | null = null
  private source: AudioNode | null = null
  private stateListener: ((running: boolean) => void) | null = null
  private fftSize = 2048

  get context(): AudioContext {
    if (!this.ctx) this.create()
    return this.ctx as AudioContext
  }

  get sampleRate(): number {
    return this.ctx?.sampleRate ?? 48000
  }

  get binCount(): number {
    return this.fftSize / 2
  }

  /** PCM 环形缓冲积压样本数；持续偏高说明主线程消费跟不上 */
  get pcmBacklog(): number {
    return readPcmBacklog()
  }

  get running(): boolean {
    return this.ctx?.state === 'running'
  }

  onStateChange(listener: (running: boolean) => void): void {
    this.stateListener = listener
  }

  attach(source: AudioNode): void {
    this.detach()
    source.connect(this.analyser as AnalyserNode)
    this.source = source
  }

  detach(): void {
    if (!this.source) return
    try {
      this.source.disconnect()
    } catch {
      // 节点已随上下文关闭时 disconnect 会抛错，忽略
    }
    this.source = null
  }

  setFftSize(size: number): void {
    this.fftSize = size
    if (this.analyser) this.analyser.fftSize = size
  }

  /** 把当前频谱写入 target；上下文未运行时不写并返回 false */
  readBins(target: Uint8Array<ArrayBuffer>): boolean {
    if (!this.analyser || !this.ctx || this.ctx.state !== 'running') return false
    this.analyser.getByteFrequencyData(target)
    return true
  }

  async resume(): Promise<void> {
    if (this.ctx && this.ctx.state !== 'running') await this.ctx.resume()
  }

  async dispose(): Promise<void> {
    this.detach()
    try {
      this.sink?.disconnect()
    } catch {
      // 上下文已关闭
    }
    const ctx = this.ctx
    this.ctx = null
    this.analyser = null
    this.sink = null
    this.stateListener = null
    if (ctx && ctx.state !== 'closed') await ctx.close().catch(() => undefined)
  }

  private create(): void {
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    const analyser = ctx.createAnalyser()
    analyser.minDecibels = MIN_DECIBELS
    analyser.maxDecibels = MAX_DECIBELS
    // 时间平滑全部由处理层完成，这里保持原始频谱
    analyser.smoothingTimeConstant = 0
    analyser.fftSize = this.fftSize

    const sink = ctx.createGain()
    sink.gain.value = 0
    analyser.connect(sink)
    sink.connect(ctx.destination)

    ctx.addEventListener('statechange', () => {
      this.stateListener?.(ctx.state === 'running')
    })

    this.ctx = ctx
    this.analyser = analyser
    this.sink = sink
  }
}
