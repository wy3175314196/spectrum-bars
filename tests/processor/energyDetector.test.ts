import { describe, expect, it } from 'vitest'
import { EnergyDetector } from '../../src/renderer/processor/EnergyDetector'

/** 生成一帧柱高：前 half 根为 level，其余为 0 */
function frame(count: number, level: number): Float32Array {
  const a = new Float32Array(count)
  a.fill(level)
  return a
}

function run(det: EnergyDetector, level: number, seconds: number, count = 32, dt = 1 / 60): void {
  const f = frame(count, level)
  const steps = Math.round(seconds / dt)
  for (let i = 0; i < steps; i++) det.step(f, count, dt)
}

describe('EnergyDetector', () => {
  it('初始为 0', () => {
    expect(new EnergyDetector().value).toBe(0)
  })

  it('持续安静时保持低调', () => {
    const det = new EnergyDetector()
    run(det, 0.02, 6)
    expect(det.value).toBeLessThan(0.25)
  })

  it('持续高能量时强度显著升高', () => {
    const det = new EnergyDetector()
    run(det, 0.85, 4)
    expect(det.value).toBeGreaterThan(0.45)
  })

  it('安静段落比激烈段落强度低', () => {
    const quiet = new EnergyDetector()
    run(quiet, 0.05, 5)
    const loud = new EnergyDetector()
    run(loud, 0.85, 5)
    expect(quiet.value).toBeLessThan(loud.value)
  })

  it('能量突增会触发 onset', () => {
    const det = new EnergyDetector()
    run(det, 0.02, 3)
    const before = det.value
    // 突然爆一下
    let onset = false
    const strong = frame(32, 0.95)
    for (let i = 0; i < 20; i++) {
      det.step(strong, 32, 1 / 60)
      if (det.onset) onset = true
    }
    expect(onset).toBe(true)
    expect(det.value).toBeGreaterThan(before)
  })

  it('静音后缓慢回落而不是立刻归零', () => {
    const det = new EnergyDetector()
    run(det, 0.9, 4)
    const peak = det.value
    run(det, 0, 0.2)
    // 0.2 秒内应该还有明显余温
    expect(det.value).toBeGreaterThan(peak * 0.4)
  })

  it('长时间静音后回落到低值', () => {
    const det = new EnergyDetector()
    run(det, 0.9, 4)
    run(det, 0, 8)
    expect(det.value).toBeLessThan(0.2)
  })

  it('输出始终在 0..1 之间', () => {
    const det = new EnergyDetector()
    for (const level of [0, 0.3, 0.7, 1, 0.1, 0.95]) {
      run(det, level, 1)
      expect(det.value).toBeGreaterThanOrEqual(0)
      expect(det.value).toBeLessThanOrEqual(1)
    }
  })

  it('reset 后回到初始状态', () => {
    const det = new EnergyDetector()
    run(det, 0.9, 3)
    det.reset()
    expect(det.value).toBe(0)
    expect(det.fastEnergy).toBe(0)
  })

  it('柱数为 0 或 dt 为 0 时不崩', () => {
    const det = new EnergyDetector()
    det.step(new Float32Array(0), 0, 1 / 60)
    det.step(frame(8, 0.5), 8, 0)
    expect(det.value).toBe(0)
  })
})
