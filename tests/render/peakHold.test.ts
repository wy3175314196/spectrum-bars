import { describe, expect, it } from 'vitest'
import { PeakHold } from '../../src/renderer/render/PeakHold'

/** 推进 seconds 秒，每帧 1/60 */
function run(peak: PeakHold, current: Float32Array, count: number, seconds: number): void {
  const steps = Math.round(seconds * 60)
  for (let i = 0; i < steps; i++) peak.step(current, count, 1 / 60)
}

describe('PeakHold', () => {
  it('创新高时立即跟上', () => {
    const p = new PeakHold()
    p.step(new Float32Array([100]), 1, 1 / 60)
    expect(p.values[0]).toBeCloseTo(100)
  })

  it('到达峰值后短暂停留', () => {
    const p = new PeakHold()
    const high = new Float32Array([200])
    p.step(high, 1, 1 / 60)
    // 停留期内几乎不动
    run(p, new Float32Array([10]), 1, 0.08)
    expect(p.values[0]).toBeGreaterThan(190)
  })

  it('停留结束后快速回落', () => {
    const p = new PeakHold()
    p.step(new Float32Array([200]), 1, 1 / 60)
    // 停留 0.12s + 0.25s 回落，应已落到接近当前值
    run(p, new Float32Array([10]), 1, 0.37)
    expect(p.values[0]).toBeLessThan(40)
  })

  it('0.5 秒内基本落干净', () => {
    const p = new PeakHold()
    p.step(new Float32Array([250]), 1, 1 / 60)
    run(p, new Float32Array([0]), 1, 0.5)
    expect(p.values[0]).toBeLessThan(5)
  })

  it('回落速度与幅度无关（指数逼近）', () => {
    const small = new PeakHold()
    const big = new PeakHold()
    small.step(new Float32Array([20]), 1, 1 / 60)
    big.step(new Float32Array([200]), 1, 1 / 60)
    run(small, new Float32Array([0]), 1, 0.4)
    run(big, new Float32Array([0]), 1, 0.4)
    // 都落到各自初始值的 10% 以内
    expect(small.values[0] / 20).toBeLessThan(0.1)
    expect(big.values[0] / 200).toBeLessThan(0.1)
  })

  it('不会落到当前值以下', () => {
    const p = new PeakHold()
    p.step(new Float32Array([100]), 1, 1 / 60)
    run(p, new Float32Array([60]), 1, 1.0)
    expect(p.values[0]).toBeGreaterThanOrEqual(60)
  })

  it('reset 清空所有状态', () => {
    const p = new PeakHold()
    p.step(new Float32Array([100]), 1, 1 / 60)
    p.reset()
    expect(p.values[0]).toBe(0)
  })

  it('扩容后新柱从 0 开始', () => {
    const p = new PeakHold()
    p.step(new Float32Array([100]), 1, 1 / 60)
    p.step(new Float32Array([100, 50]), 2, 1 / 60)
    expect(p.values[1]).toBeCloseTo(50)
  })
})
