import type { AudioSourceInfo } from '../../shared/status'
import type { CaptureProvider } from './CaptureProvider'

/**
 * 开发与验证用的合成信号：一段像模像样的电子乐循环。
 *
 * 走与真实采集完全相同的 AnalyserNode 链路，因此可以脱离系统音频调视觉。
 *
 * 频段要**铺满**：只有底鼓和贝斯时中高频柱全是空的，
 * 看到的是"一条线"而不是"满屏频谱"，根本没法判断发光、粒子和律动。
 * 所以这里除了鼓组，还铺了带泛音的和弦、宽带的军鼓与镲片。
 */
export class MockCaptureProvider implements CaptureProvider {
  readonly id = 'mock' as const
  readonly selectable = false

  private node: AudioBufferSourceNode | null = null

  /** 合成信号不会意外结束 */
  onEnded(): void {}

  async listSources(): Promise<AudioSourceInfo[]> {
    return [{ id: 'mock', label: '模拟信号（开发用）', isDefault: true }]
  }

  async open(ctx: AudioContext, _sourceId: string | null, signal: AbortSignal): Promise<AudioNode> {
    if (signal.aborted) throw new Error('启动已取消')
    const seconds = 8
    const length = ctx.sampleRate * seconds
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    const sr = ctx.sampleRate
    let sweepPhase = 0
    let noise = 0x1234abcd

    /** 线性同余噪声：比 Math.random 快，而且循环里结果确定 */
    const white = (): number => {
      noise = (Math.imul(noise, 1664525) + 1013904223) | 0
      return (noise >>> 8) / 0x00800000 - 1
    }

    // 和弦：每 2 秒换一个根音，四个音叠出泛音列，中频段因此有内容
    const roots = [220, 174.6, 261.6, 196]
    const ratios = [1, 1.5, 2, 3, 4, 5.04]

    for (let i = 0; i < length; i++) {
      const t = i / sr
      const beat = t % 0.5
      const hat = t % 0.25
      const snare = (t + 0.25) % 1
      const chordIndex = Math.floor(t / 2) % roots.length
      const root = roots[chordIndex]

      // 底鼓：每 0.5 秒一次，音高快速下滑
      const kickFreq = 48 + 90 * Math.exp(-beat * 28)
      const kick = Math.sin(2 * Math.PI * kickFreq * beat) * Math.exp(-beat * 7) * 0.9

      // 贝斯：跟着和弦根音走
      const bass =
        Math.sin(2 * Math.PI * (root / 2) * t) * 0.24 * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.5 * t))

      // 和弦铺底：泛音逐级衰减，模拟真实乐器的频谱分布
      const padEnv = 0.55 + 0.45 * Math.sin(2 * Math.PI * 0.25 * t - Math.PI / 2)
      let pad = 0
      for (let k = 0; k < ratios.length; k++) {
        pad += Math.sin(2 * Math.PI * root * ratios[k] * t) * (0.16 / (1 + k * 0.6))
      }
      pad *= padEnv

      // 军鼓：第 2、4 拍，宽带噪声 + 一点音高感
      const snareHit =
        (white() * 0.5 + Math.sin(2 * Math.PI * 190 * snare) * 0.25) * Math.exp(-snare * 16) * 0.55

      // 踩镲：八分音符，反拍加重
      const hatAccent = hat > 0.11 && hat < 0.2 ? 1.5 : 0.8
      const hats = white() * Math.exp(-hat * 48) * 0.26 * hatAccent

      // 扫频：8 秒内从 500Hz 扫到 9kHz，给高频段一点持续变化
      const sweepFreq = 500 * 18 ** (t / seconds)
      sweepPhase += (2 * Math.PI * sweepFreq) / sr
      const sweep = Math.sin(sweepPhase) * 0.08

      const mix = kick + bass + pad + snareHit + hats + sweep
      data[i] = Math.max(-1, Math.min(1, mix * 0.2))
    }

    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = true
    source.start()
    this.node = source
    return source
  }

  async close(): Promise<void> {
    const node = this.node
    this.node = null
    if (!node) return
    try {
      node.stop()
      node.disconnect()
    } catch {
      // 已停止
    }
  }
}
