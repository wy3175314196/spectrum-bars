import { DB_RANGE } from '../../shared/constants'
import { BandMapper } from './BandMapper'
import { Smoother } from './Smoother'

export interface ProcessorConfig {
  barCount: number
  fftSize: number
  sampleRate: number
  minFreq: number
  maxFreq: number
  gainDb: number
  smoothing: number
}

/**
 * 噪声门阈值（0..1 的归一化幅度）。
 *
 * 真实静音在 FFT 之后并不是精确的 0：设备底噪、dither、重采样残差都会留下
 * 一丁点能量，归一化后通常在 0.004~0.02。旧代码只对"恰好为 0"做特殊处理，
 * 这些底噪就被增益放大成一排可见的柱子，表现为"没放声音频谱也在起伏"。
 *
 * 取 0.025 略高于常见底噪，并把门限以下的值平滑压到 0（而不是硬切），
 * 避免在门限附近来回跳变导致柱子闪烁。
 */
const NOISE_GATE = 0.025

/**
 * 处理层入口：FFT 频点 → 0..1 的柱高。
 * 纯 TypeScript，不依赖 Web Audio 与 DOM，可直接在 Node 里单测。
 */
export class SpectrumProcessor {
  private readonly mapper = new BandMapper()
  private readonly smoother = new Smoother()
  private targets = new Float32Array(0)
  private count = 0
  private gainOffset = 0

  configure(config: ProcessorConfig): void {
    this.count = config.barCount
    if (this.targets.length < config.barCount) this.targets = new Float32Array(config.barCount)
    this.mapper.configure(config.barCount, config.fftSize, config.sampleRate, config.minFreq, config.maxFreq)
    this.smoother.configure(config.smoothing)
    // 字节数据是 dB 刻度，灵敏度直接按 dB 偏移
    this.gainOffset = config.gainDb / DB_RANGE
  }

  /** 把 bins 折算成柱高写入 out（out 同时是平滑状态） */
  process(bins: Uint8Array, dt: number, out: Float32Array): void {
    const count = Math.min(this.count, out.length)
    const targets = this.targets
    this.mapper.map(bins, targets)
    for (let i = 0; i < count; i++) {
      // 先按"原始能量"过门，再叠增益。
      // 顺序反过来会把 0 + 正增益当成有效信号，静音也被抬成一排柱子。
      const raw = gate(targets[i])
      targets[i] = raw > 0 ? Math.min(1, raw + this.gainOffset) : 0
    }
    this.smoother.step(targets, out, count, dt)
  }
}

/**
 * 噪声门。门限以下直接归零，门限以上线性映射到 0..1。
 *
 * 不设过渡带：真实静音时设备底噪在 0.004~0.02，如果给过渡带，
 * 底噪会留下 0.008 左右的残值，再被 +12dB 增益放大成 0.18 的可见柱子，
 * 表现为"没放声音频谱也在起伏"。宁可硬切，也不让底噪漏过去。
 */
function gate(value: number): number {
  if (value < NOISE_GATE) return 0
  return Math.min(1, value)
}
