import type { AudioSourceInfo } from '../../shared/status'
import type { CaptureProvider } from './CaptureProvider'

/**
 * 开发与验证用的合成信号：底鼓 + 贝斯 + 和弦 + 踩镲 + 扫频。
 * 走与真实采集完全相同的 AnalyserNode 链路，因此可以脱离系统音频调视觉。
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
    const seconds = 4
    const length = ctx.sampleRate * seconds
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    const sr = ctx.sampleRate
    let sweepPhase = 0
    let noise = 0x1234abcd

    for (let i = 0; i < length; i++) {
      const t = i / sr
      const beat = t % 0.5
      const hat = t % 0.25

      // 底鼓：每 0.5 秒一次，音高快速下滑
      const kickFreq = 48 + 90 * Math.exp(-beat * 28)
      const kick = Math.sin(2 * Math.PI * kickFreq * beat) * Math.exp(-beat * 7) * 0.9

      const bass = Math.sin(2 * Math.PI * 110 * t) * 0.22 * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.5 * t))

      const padEnv = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.25 * t - Math.PI / 2)
      const pad =
        (Math.sin(2 * Math.PI * 440 * t) * 0.12 +
          Math.sin(2 * Math.PI * 660 * t) * 0.1 +
          Math.sin(2 * Math.PI * 880 * t) * 0.08) *
        padEnv

      // 踩镲：线性同余噪声，快速衰减
      noise = (Math.imul(noise, 1664525) + 1013904223) | 0
      const white = (noise >>> 8) / 0x00800000 - 1
      const hats = white * Math.exp(-hat * 55) * 0.22

      // 扫频：4 秒内从 500Hz 扫到 9kHz
      const sweepFreq = 500 * 18 ** (t / seconds)
      sweepPhase += (2 * Math.PI * sweepFreq) / sr
      const sweep = Math.sin(sweepPhase) * 0.1

      // 整体压到接近真实音乐的每 bin 电平，避免所有柱都顶到上限
      data[i] = Math.max(-1, Math.min(1, (kick + bass + pad + hats + sweep) * 0.12))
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
