/**
 * 峰值保持：记录每根柱曾经达到的最高点，到达后停留一小会儿再回落。
 * 像老式音响的 LED 峰值灯，让画面看起来"有记忆"。
 *
 * 为什么用指数逼近而不是重力加速：
 * 早先用 `gravity = 1.1`（单位 px/s²）累加到速度上，而柱高量纲是像素（最大约 250px），
 * 一秒后速度才 1.1 px/s —— 峰值块几乎钉在原地不动，看起来像卡住了。
 * 改成按比例指数逼近，回落时间与幅度无关：无论从 250px 还是 20px 开始，
 * 都是同一个时长落回当前值，观感一致，也不受帧率影响。
 */
export class PeakHold {
  private peaks = new Float32Array(0)
  /** 每根柱还需保持的剩余时间 */
  private timers = new Float32Array(0)

  /** 到达峰值后的停留时长（秒）。太长会显得拖沓，太短就没有"记忆感" */
  private holdTime = 0.12

  /** 回落速率（1/s）：越大落得越快。16 约等于 0.2 秒落完 95% */
  private fallRate = 16

  /**
   * 调整保持时长与回落速度（倍率，1 = 标准）。
   * holdMul 越大停得越久，fallMul 越大落得越快。
   */
  configure(holdMul: number, fallMul: number): void {
    this.holdTime = Math.max(0.01, 0.12 * holdMul)
    this.fallRate = Math.max(1, 16 * fallMul)
  }

  ensure(count: number): void {
    if (this.peaks.length >= count) return
    this.peaks = new Float32Array(count)
    this.timers = new Float32Array(count)
  }

  /**
   * 推进一帧。
   * @param current 当前柱高（与 peaks 同量纲）
   */
  step(current: Float32Array, count: number, dt: number): void {
    this.ensure(count)
    const { peaks, timers } = this
    // 与帧时长无关的插值系数
    const k = 1 - Math.exp(-this.fallRate * Math.max(0, dt))
    for (let i = 0; i < count; i++) {
      const v = current[i]
      if (v >= peaks[i]) {
        // 创新高：立即跟上，并重置停留计时
        peaks[i] = v
        timers[i] = this.holdTime
        continue
      }
      if (timers[i] > 0) {
        timers[i] -= dt
        continue
      }
      peaks[i] += (v - peaks[i]) * k
      // 足够接近就吸附到当前值，避免留下永远追不上的小数尾巴
      if (peaks[i] - v < 0.4) peaks[i] = v
    }
  }

  get values(): Float32Array {
    return this.peaks
  }

  reset(): void {
    this.peaks.fill(0)
    this.timers.fill(0)
  }
}
