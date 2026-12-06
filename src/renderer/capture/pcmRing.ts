/**
 * 环形缓冲：音频线程（AudioWorklet）写入 PCM，渲染时按需读取。
 * 满了丢最旧的样本，空了返回 0（静音）。全程不分配内存。
 */
export class PcmRing {
  private readonly buffer: Float32Array
  private head = 0
  private size = 0

  constructor(capacity: number) {
    this.buffer = new Float32Array(capacity)
  }

  get available(): number {
    return this.size
  }

  /**
   * 写入新样本。
   *
   * @param maxBacklog 积压上限（样本数）。超过就丢弃最旧的数据。
   *
   * 为什么必须限：消费端按 AudioContext 的采样率稳定读取，
   * 一旦生产偶尔快于消费（IPC 抖动、音频线程饥饿），积压不会自己消失——
   * 消费速度不会因为积压而加快。结果是延迟持续累积，
   * 表现为「频谱越来越跟不上音乐」。
   *
   * 实时可视化宁可丢掉几毫秒的波形，也不能让延迟无上限增长。
   */
  push(samples: Float32Array, maxBacklog = 0): void {
    const capacity = this.buffer.length
    let offset = 0
    let count = samples.length
    if (count > capacity) {
      offset = count - capacity
      count = capacity
    }
    if (this.size + count > capacity) this.size = capacity - count
    let write = this.head
    for (let i = 0; i < count; i++) {
      this.buffer[write] = samples[offset + i]
      write = write + 1 === capacity ? 0 : write + 1
    }
    this.head = write
    this.size += count

    // 裁剪最旧的数据：read() 从 head - size 取，减小 size 即丢弃队首
    if (maxBacklog > 0 && this.size > maxBacklog) {
      this.size = maxBacklog
    }
  }

  /** 取下一个样本；没有数据时返回 0 */
  read(): number {
    if (this.size === 0) return 0
    let tail = this.head - this.size
    if (tail < 0) tail += this.buffer.length
    this.size--
    return this.buffer[tail]
  }
}
