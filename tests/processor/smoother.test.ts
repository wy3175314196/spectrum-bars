import { describe, expect, it } from 'vitest'
import { Smoother } from '../../src/renderer/processor/Smoother'

describe('Smoother', () => {
  it('上升快、回落慢', () => {
    const smoother = new Smoother()
    smoother.configure(0.6)
    const targets = new Float32Array([1])
    const state = new Float32Array([0])

    smoother.step(targets, state, 1, 1 / 60)
    const risen = state[0]
    expect(risen).toBeGreaterThan(0)
    expect(risen).toBeLessThan(1)

    targets[0] = 0
    const before = state[0]
    smoother.step(targets, state, 1, 1 / 60)
    const fallen = before - state[0]
    expect(fallen).toBeGreaterThan(0)
    expect(fallen).toBeLessThan(risen)
  })

  it('与帧率无关：30/60/144Hz 下 1 秒后的结果一致', () => {
    const run = (fps: number): number => {
      const smoother = new Smoother()
      smoother.configure(0.6)
      const targets = new Float32Array([1])
      const state = new Float32Array([0])
      for (let i = 0; i < fps; i++) smoother.step(targets, state, 1, 1 / fps)
      return state[0]
    }
    const a = run(30)
    const b = run(60)
    const c = run(144)
    expect(a).toBeCloseTo(b, 6)
    expect(b).toBeCloseTo(c, 6)
    // 起跳时间常数固定 12ms，与平滑度无关
    expect(a).toBeCloseTo(1 - Math.exp(-1 / 0.012), 6)
  })

  it('平滑度只影响回落，不影响起跳', () => {
    const rise = (smoothing: number): number => {
      const smoother = new Smoother()
      smoother.configure(smoothing)
      const state = new Float32Array([0])
      smoother.step(new Float32Array([1]), state, 1, 1 / 60)
      return state[0]
    }
    // 起跳必须一致：平滑度再高也不能让柱子慢慢爬，否则听起来就是"频谱比声音晚"
    expect(rise(0)).toBeCloseTo(rise(0.5), 6)
    expect(rise(0.5)).toBeCloseTo(rise(0.95), 6)

    // 回落才该随平滑度变化：平滑度越高，掉得越慢
    const fall = (smoothing: number): number => {
      const smoother = new Smoother()
      smoother.configure(smoothing)
      const state = new Float32Array([1])
      smoother.step(new Float32Array([0]), state, 1, 1 / 60)
      return 1 - state[0]
    }
    expect(fall(0.95)).toBeLessThan(fall(0.5))
  })
})
