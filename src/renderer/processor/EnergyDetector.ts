/**
 * 音乐情绪检测：把"这首曲子此刻有多嗨"量化成 0..1。
 *
 * 两个信号合成：
 * 1. 能量张力 —— 短窗平均能量 / 长窗平均能量。持续密集的鼓点会让短窗远高于长窗。
 * 2. 节拍冲击 —— 能量相对上一帧的突增超过阈值时判定为一个 onset，
 *    触发一次脉冲，随后按半衰期衰减，产生"随鼓点一跳一跳"的观感。
 *
 * 输出同时做了快攻慢放：嗨起来要立刻响应，安静下来要慢慢平复，
 * 否则安静段落会突兀地"啪"一下变平。
 */
export class EnergyDetector {
  /** 短窗时间常数（秒）：反映最近约 0.4 秒的强度 */
  private readonly fastTau = 0.4
  /** 长窗时间常数（秒）：反映最近约 4 秒的平均强度 */
  private readonly slowTau = 4
  /** 两次节拍之间的最小间隔（秒），防止一个鼓点被连判多次 */
  private readonly refractory = 0.11
  /** 脉冲衰减半衰期（秒） */
  private readonly pulseHalfLife = 0.22

  private fast = 0
  private slow = 0
  private pulse = 0
  private sinceOnset = 99
  /** 平滑后的输出，避免数值抖动 */
  private level = 0
  private sawOnset = false

  /** 当前情绪强度 0..1 */
  get value(): number {
    return this.level
  }

  /** 上一帧是否刚检测到节拍冲击 */
  get onset(): boolean {
    return this.sawOnset
  }

  /**
   * 当前节拍脉冲 0..1：命中鼓点瞬间为 1，随后按半衰期衰减。
   *
   * onset 只说"这一帧有没有鼓点"，渲染层要的是"现在还剩多少冲击感" ——
   * 后者才能做出跟着鼓点一涨一落的连续观感。
   */
  get beat(): number {
    return this.pulse
  }

  get fastEnergy(): number {
    return this.fast
  }

  get slowEnergy(): number {
    return this.slow
  }

  reset(): void {
    this.fast = 0
    this.slow = 0
    this.pulse = 0
    this.sinceOnset = 99
    this.level = 0
    this.sawOnset = false
  }

  /**
   * 推进一帧。
   * @param levels 当前柱高（0..1）
   * @param count 柱数
   * @param dt 秒
   */
  step(levels: Float32Array, count: number, dt: number): void {
    if (count <= 0 || dt <= 0) return
    this.sinceOnset += dt
    this.sawOnset = false

    // 当前帧的能量：只取低频段。
    // 鼓点（底鼓/军鼓）的能量几乎全在低频，用全频段平均值会被中高频稀释，
    // 82 根柱平均下来鼓点的瞬时抬升只剩零点几，根本跨不过阈值。
    const bassCount = Math.max(4, Math.floor(count * 0.35))
    let sum = 0
    for (let i = 0; i < bassCount; i++) sum += levels[i]
    const energy = sum / bassCount

    const fastK = 1 - Math.exp(-dt / this.fastTau)
    const slowK = 1 - Math.exp(-dt / this.slowTau)
    const prevFast = this.fast

    // 节拍判定必须在更新包络之前算：
    // 用"当前帧能量 vs 已有包络"的差值，而不是"包络这一帧涨了多少"。
    // 后者每帧只有 (energy - fast) * fastK ≈ 4% 的增量，永远到不了阈值，
    // 这就是之前 onsets 一直是 0 的根因。
    const rise = energy - prevFast

    this.fast += (energy - this.fast) * fastK
    this.slow += (energy - this.slow) * slowK

    // 相对阈值（响应能量比例突变）+ 绝对下限（防止极安静段的噪声误触发）。
    // 系数不能大：连续鼓点下包络已经稳定在 0.6 左右，
    // 每个鼓点的瞬时抬升只有 0.1 量级，0.32 的系数会把它们全部筛掉。
    const threshold = Math.max(0.02, prevFast * 0.18)
    if (this.sinceOnset >= this.refractory && rise > threshold) {
      this.pulse = 1
      this.sinceOnset = 0
      this.sawOnset = true
    }

    // 脉冲按半衰期指数衰减
    if (this.pulse > 0) {
      this.pulse *= 0.5 ** (dt / this.pulseHalfLife)
      if (this.pulse < 0.002) this.pulse = 0
    }

    // 张力：短窗相对长窗的超出比例，0..1
    const tension = this.slow > 1e-4 ? clamp01((this.fast / this.slow - 1) / 1.2) : 0
    // 绝对响度也参与：很轻的段落即使起伏大也不该全速嗨
    const loudness = clamp01(this.fast / 0.35)

    const target = clamp01(tension * 0.6 + this.pulse * 0.5 + loudness * 0.35)

    // 快攻慢放：上升用 60% 直接逼近，下降用时间常数缓慢回落
    if (target > this.level) {
      this.level += (target - this.level) * 0.6
    } else {
      this.level += (target - this.level) * (1 - Math.exp(-dt / 0.55))
    }
    this.level = clamp01(this.level)
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : Math.min(v, 1)
}
