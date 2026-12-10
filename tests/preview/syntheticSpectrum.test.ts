import { describe, expect, it } from 'vitest'
import {
  BEAT_PERIOD,
  moodAt,
  PULSE_HALF_LIFE,
  pulseAt,
  SyntheticSpectrum
} from '../../src/renderer/preview/syntheticSpectrum'

const FRAME = 1 / 60
const BARS = 64

/** 按固定帧率跑一段，返回每帧的柱高快照 */
function run(seconds: number, count = BARS): Float32Array[] {
  const synth = new SyntheticSpectrum()
  const out = new Float32Array(count)
  const frames: Float32Array[] = []
  const steps = Math.round(seconds / FRAME)
  for (let i = 0; i < steps; i++) {
    synth.advance(FRAME)
    const frame = synth.sample(count, out)
    frames.push(new Float32Array(frame.levels))
  }
  return frames
}

describe('SyntheticSpectrum', () => {
  it('柱高始终落在 0..1', () => {
    for (const frame of run(3)) {
      for (const value of frame) {
        expect(value).toBeGreaterThanOrEqual(0)
        expect(value).toBeLessThanOrEqual(1)
      }
    }
  })

  it('相邻帧之间连续：中高频除起音瞬间外没有突跳', () => {
    const synth = new SyntheticSpectrum()
    const out = new Float32Array(BARS)
    // 低频的鼓点本来就是瞬态（真实频谱也会这样），只看中高频的连续性
    const first = Math.floor(BARS * 0.35)
    let prev: Float32Array | null = null
    let maxDelta = 0
    for (let i = 0; i < 180; i++) {
      synth.advance(FRAME)
      const frame = synth.sample(BARS, out)
      const current = new Float32Array(frame.levels)
      const phase = synth.currentTime % 0.25
      // 起音后 50ms 内是瞬态（鼓点、踩镲），不参与连续性判定
      if (prev && phase > 0.05) {
        for (let j = first; j < BARS; j++) {
          maxDelta = Math.max(maxDelta, Math.abs(current[j] - prev[j]))
        }
      }
      prev = current
    }
    expect(maxDelta).toBeLessThan(0.05)
  })

  it('节拍交界处没有断点：鼓点前后取值连续', () => {
    const synth = new SyntheticSpectrum()
    const out = new Float32Array(BARS)
    synth.advance(BEAT_PERIOD - 0.0005)
    synth.sample(BARS, out)
    const before = new Float32Array(out)
    synth.advance(0.001)
    synth.sample(BARS, out)
    const after = new Float32Array(out)
    let maxDelta = 0
    for (let i = 0; i < BARS; i++) {
      maxDelta = Math.max(maxDelta, Math.abs(after[i] - before[i]))
    }
    expect(maxDelta).toBeLessThan(0.02)
  })

  it('每个节拍点触发一次 onset', () => {
    const synth = new SyntheticSpectrum()
    const out = new Float32Array(BARS)
    const hits: number[] = []
    for (let i = 0; i < 120; i++) {
      synth.advance(FRAME)
      const frame = synth.sample(BARS, out)
      if (frame.onset) hits.push(synth.currentTime)
    }
    // 两秒内四个节拍；浮点累积可能让某一拍晚一帧，所以给一个的余量
    expect(hits.length).toBeGreaterThanOrEqual(4)
    expect(hits.length).toBeLessThanOrEqual(5)
    for (let i = 1; i < hits.length; i++) {
      expect(hits[i] - hits[i - 1]).toBeCloseTo(BEAT_PERIOD, 1)
    }
  })

  it('pulse 在鼓点瞬间为 1，之后按半衰期衰减', () => {
    expect(pulseAt(0)).toBe(1)
    expect(pulseAt(BEAT_PERIOD)).toBe(1)
    expect(pulseAt(PULSE_HALF_LIFE)).toBeCloseTo(0.5, 2)
    expect(pulseAt(PULSE_HALF_LIFE * 2)).toBeCloseTo(0.25, 2)
  })

  it('pulse 与 mood 始终落在 0..1', () => {
    for (let t = 0; t < 6; t += 0.01) {
      expect(pulseAt(t)).toBeGreaterThanOrEqual(0)
      expect(pulseAt(t)).toBeLessThanOrEqual(1)
      expect(moodAt(t)).toBeGreaterThanOrEqual(0)
      expect(moodAt(t)).toBeLessThanOrEqual(1)
    }
  })

  it('低频段能量高于高频段', () => {
    const frames = run(2)
    let low = 0
    let high = 0
    let samples = 0
    for (const frame of frames) {
      for (let i = 0; i < BARS; i++) {
        const p = i / (BARS - 1)
        if (p < 0.2) low += frame[i]
        else if (p > 0.6) high += frame[i]
      }
      samples++
    }
    expect(low / samples).toBeGreaterThan(high / samples)
  })

  it('大多数柱子都有能量，不是只有几个频率有值', () => {
    const frames = run(1)
    const frame = frames[frames.length - 1]
    let active = 0
    for (const value of frame) {
      if (value > 0.01) active++
    }
    expect(active).toBeGreaterThan(BARS * 0.6)
  })

  it('同一时间轴上结果完全确定', () => {
    const a = new SyntheticSpectrum()
    const b = new SyntheticSpectrum()
    const outA = new Float32Array(BARS)
    const outB = new Float32Array(BARS)
    for (let i = 0; i < 120; i++) {
      a.advance(FRAME)
      b.advance(FRAME)
      a.sample(BARS, outA)
      b.sample(BARS, outB)
      expect(Array.from(outA)).toEqual(Array.from(outB))
    }
  })

  it('采样复用同一个帧对象与柱高数组，不每帧分配', () => {
    const synth = new SyntheticSpectrum()
    const out = new Float32Array(BARS)
    synth.advance(FRAME)
    const first = synth.sample(BARS, out)
    synth.advance(FRAME)
    const second = synth.sample(BARS, out)
    expect(second).toBe(first)
    expect(second.levels).toBe(out)
  })

  it('非法的时间步长被忽略，不会污染信号', () => {
    const synth = new SyntheticSpectrum()
    synth.advance(Number.NaN)
    synth.advance(-1)
    expect(synth.currentTime).toBe(0)
    const out = new Float32Array(BARS)
    const frame = synth.sample(BARS, out)
    for (const value of frame.levels) {
      expect(Number.isFinite(value)).toBe(true)
    }
  })
})
