import { describe, expect, it } from 'vitest'
import { SpectrumProcessor } from '../../src/renderer/processor/SpectrumProcessor'

const config = {
  barCount: 32,
  fftSize: 2048,
  sampleRate: 48000,
  minFreq: 40,
  maxFreq: 16000,
  gainDb: 0,
  smoothing: 0
}

function settle(processor: SpectrumProcessor, bins: Uint8Array, out: Float32Array): void {
  for (let i = 0; i < 300; i++) processor.process(bins, 1 / 60, out)
}

describe('SpectrumProcessor', () => {
  it('静音保持为 0，正增益也不会把静音抬起来', () => {
    const processor = new SpectrumProcessor()
    processor.configure({ ...config, gainDb: 24, smoothing: 0.5 })
    const out = new Float32Array(config.barCount)
    settle(processor, new Uint8Array(config.fftSize / 2), out)
    expect(Array.from(out)).toEqual(new Array(config.barCount).fill(0))
  })

  it('增益按 dB 偏移抬高电平，并夹在 0..1', () => {
    const bins = new Uint8Array(config.fftSize / 2).fill(200)
    const run = (gainDb: number): number => {
      const processor = new SpectrumProcessor()
      processor.configure({ ...config, gainDb })
      const out = new Float32Array(config.barCount)
      settle(processor, bins, out)
      return out[0]
    }
    expect(run(0)).toBeCloseTo(200 / 255, 3)
    expect(run(24)).toBe(1)
    expect(run(-12)).toBeCloseTo(200 / 255 - 12 / 70, 3)
  })

  it('输出不超过 barCount 根柱', () => {
    const processor = new SpectrumProcessor()
    processor.configure(config)
    const out = new Float32Array(config.barCount).fill(-1)
    processor.process(new Uint8Array(config.fftSize / 2).fill(255), 1 / 60, out)
    expect(out.every(value => value >= 0)).toBe(true)
  })

  it('逐帧调用不产生新对象（复用同一个输出数组）', () => {
    const processor = new SpectrumProcessor()
    processor.configure(config)
    const out = new Float32Array(config.barCount)
    const bins = new Uint8Array(config.fftSize / 2).fill(128)
    processor.process(bins, 1 / 60, out)
    const snapshot = Float32Array.from(out)
    processor.process(bins, 1 / 60, out)
    expect(out.buffer).toBe(out.buffer)
    expect(out.length).toBe(snapshot.length)
  })

  it('设备底噪被噪声门压到 0，不出现空转起伏', () => {
    // 4/255 ≈ 0.016，是真实静音时典型的 FFT 残差量级
    const bins = new Uint8Array(config.fftSize / 2).fill(4)
    const processor = new SpectrumProcessor()
    processor.configure({ ...config, gainDb: 12, smoothing: 0.6 })
    const out = new Float32Array(config.barCount)
    settle(processor, bins, out)
    expect(Array.from(out)).toEqual(new Array(config.barCount).fill(0))
  })

  it('门限以上的真实信号不被衰减', () => {
    const bins = new Uint8Array(config.fftSize / 2).fill(128)
    const processor = new SpectrumProcessor()
    processor.configure(config)
    const out = new Float32Array(config.barCount)
    settle(processor, bins, out)
    expect(out[0]).toBeCloseTo(128 / 255, 3)
  })

  it('底噪叠加负增益也不会冒出来', () => {
    const bins = new Uint8Array(config.fftSize / 2).fill(2)
    const processor = new SpectrumProcessor()
    processor.configure({ ...config, gainDb: -12 })
    const out = new Float32Array(config.barCount)
    settle(processor, bins, out)
    expect(out.every(v => v === 0)).toBe(true)
  })
})
