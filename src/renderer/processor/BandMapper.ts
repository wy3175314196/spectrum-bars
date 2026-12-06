/**
 * FFT 频点 → 柱。
 * 频段按对数分布（minFreq..maxFreq），每根柱的 bin 区间在 configure 时预计算：
 * - 频段窄于一个 bin（低频、柱数多）：在频段中心对相邻两个 bin 做线性插值
 * - 频段跨多个 bin（高频）：取区间内最大值
 * 运行期 map() 只做查表与比较，零分配。
 */
export class BandMapper {
  private count = 0
  private mode = new Uint8Array(0)
  private lo = new Uint16Array(0)
  private hi = new Uint16Array(0)
  private frac = new Float32Array(0)
  private key = ''

  configure(count: number, fftSize: number, sampleRate: number, minFreq: number, maxFreq: number): void {
    const key = `${count}|${fftSize}|${sampleRate}|${minFreq}|${maxFreq}`
    if (key === this.key) return
    this.key = key
    this.count = count
    if (this.mode.length < count) {
      this.mode = new Uint8Array(count)
      this.lo = new Uint16Array(count)
      this.hi = new Uint16Array(count)
      this.frac = new Float32Array(count)
    }

    const bins = fftSize / 2
    const binHz = sampleRate / fftSize
    const ratio = (maxFreq / minFreq) ** (1 / count)

    for (let i = 0; i < count; i++) {
      const k0 = (minFreq * ratio ** i) / binHz
      const k1 = (minFreq * ratio ** (i + 1)) / binHz
      if (k1 - k0 < 1) {
        const center = Math.min(bins - 1.001, Math.max(0, (k0 + k1) / 2))
        const base = Math.floor(center)
        this.mode[i] = 0
        this.lo[i] = base
        this.hi[i] = Math.min(bins - 1, base + 1)
        this.frac[i] = center - base
      } else {
        const lo = Math.min(bins - 1, Math.max(0, Math.ceil(k0)))
        this.mode[i] = 1
        this.lo[i] = lo
        this.hi[i] = Math.min(bins - 1, Math.max(lo, Math.floor(k1)))
      }
    }
  }

  /** 把 bins（0..255）折算成 0..1 的频段强度写入 out */
  map(bins: Uint8Array, out: Float32Array): void {
    const { mode, lo, hi, frac, count } = this
    for (let i = 0; i < count; i++) {
      const start = lo[i]
      let value: number
      if (mode[i] === 0) {
        const a = bins[start]
        const b = bins[hi[i]]
        value = a + (b - a) * frac[i]
      } else {
        value = 0
        const end = hi[i]
        for (let k = start; k <= end; k++) {
          const x = bins[k]
          if (x > value) value = x
        }
      }
      out[i] = value / 255
    }
  }
}
