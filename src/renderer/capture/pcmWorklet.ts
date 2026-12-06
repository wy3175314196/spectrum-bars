import { PcmRing } from './pcmRing'

// AudioWorklet 全局对象在 lib.dom 里没有声明，这里补上最小定义
declare const sampleRate: number
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort
  constructor(options?: AudioWorkletNodeOptions)
  abstract process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>
  ): boolean
}
declare function registerProcessor(
  name: string,
  processor: new (options?: AudioWorkletNodeOptions) => AudioWorkletProcessor
): void

/**
 * 把主线程转发来的 PCM（单声道 float32，采样率为设备混音格式）送进音频图。
 * 采样率与 AudioContext 不同时做线性插值重采样；缓冲为空时输出静音。
 */
class PcmSourceProcessor extends AudioWorkletProcessor {
  private readonly ring = new PcmRing(1 << 16)
  private readonly ratio: number
  /**
   * 积压上限（输入采样数）。
   *
   * 取 40ms：人耳对 40ms 以内的延迟几乎无感，
   * 而一旦超过 100ms，频谱和音乐就明显对不上了。
   */
  private readonly maxBacklog: number
  private position = 0
  private previous = 0
  private next = 0
  /** 每 128 个 process 块（约 0.7 秒）回报一次积压量 */
  private reportCountdown = 128

  constructor(options?: { processorOptions?: { sampleRate?: number } }) {
    super()
    const inputRate = Number(options?.processorOptions?.sampleRate ?? sampleRate)
    this.ratio = inputRate > 0 ? inputRate / sampleRate : 1
    this.maxBacklog = Math.round(inputRate * 0.04)
    this.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      this.ring.push(new Float32Array(event.data), this.maxBacklog)
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const output = outputs[0][0]
    for (let i = 0; i < output.length; i++) {
      if (this.position >= 1) {
        this.position -= 1
        this.previous = this.next
        this.next = this.ring.read()
      }
      output[i] = this.previous + (this.next - this.previous) * this.position
      this.position += this.ratio
    }
    // 定期把积压样本数报回主线程：持续偏高说明消费跟不上生产（主线程卡了）
    if (--this.reportCountdown <= 0) {
      this.reportCountdown = 128
      this.port.postMessage({ backlog: this.ring.available })
    }
    return true
  }
}

registerProcessor('pcm-source', PcmSourceProcessor)
