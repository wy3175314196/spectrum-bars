/**
 * 非对称一阶平滑：上升快、回落慢。
 * 系数按 dt 计算，因此在 30/60/144Hz 下观感一致。
 */
export class Smoother {
  private tauAttack = 0.012
  private tauRelease = 0.1

  /**
   * smoothing: 0（几乎不平滑）..0.95（很粘）
   *
   * 关键约束：**平滑度只影响回落，不影响起跳**。
   * 早先 tauAttack = tauRelease × 0.3，在 0.85 平滑度下达到 112ms 时间常数，
   * 声音已经响了柱子还在慢慢爬 —— 听起来就是"频谱比声音晚"。
   * 起跳必须固定在十几毫秒，才谈得上实时。
   */
  configure(smoothing: number): void {
    this.tauRelease = 0.015 + smoothing * 0.42
    this.tauAttack = 0.012
  }

  /** targets 为原始目标值，state 为平滑后的状态（原地更新） */
  step(targets: Float32Array, state: Float32Array, count: number, dt: number): void {
    const attack = 1 - Math.exp(-dt / this.tauAttack)
    const release = 1 - Math.exp(-dt / this.tauRelease)
    for (let i = 0; i < count; i++) {
      const target = targets[i]
      const current = state[i]
      state[i] = current + (target - current) * (target > current ? attack : release)
    }
  }
}
