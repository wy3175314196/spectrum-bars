import { describe, expect, it } from 'vitest'
import { FrameStats } from '../../src/renderer/engine/FrameStats'
import { budgetFor } from '../../src/renderer/render/quality'

/** 按固定帧间隔推进 n 帧，返回最终的档位变化次数 */
function run(stats: FrameStats, dtMs: number, frames: number, autoDegrade = true): number {
  let changes = 0
  let now = 0
  for (let i = 0; i < frames; i++) {
    now += dtMs
    if (stats.step(now, dtMs, autoDegrade)) changes++
  }
  return changes
}

describe('FrameStats', () => {
  it('满帧时保持最高档', () => {
    const s = new FrameStats()
    // 60fps 连续跑 5 秒
    run(s, 1000 / 60, 300)
    expect(s.quality).toBe(0)
    expect(s.isDegraded).toBe(false)
    expect(s.currentFps).toBeGreaterThan(55)
  })

  it('持续掉帧会降档', () => {
    const s = new FrameStats()
    // 20fps 连续跑 5 秒：4 个差窗口（每窗口 500ms）后应降一档
    run(s, 50, 100)
    expect(s.quality).toBeGreaterThanOrEqual(1)
    expect(s.isDegraded).toBe(true)
  })

  it('掉得越狠降得越多，但不会超过最低档', () => {
    const s = new FrameStats()
    run(s, 100, 400)
    expect(s.quality).toBeLessThanOrEqual(2)
    expect(s.isDegraded).toBe(true)
  })

  it('恢复流畅后会升回完整档', () => {
    const s = new FrameStats()
    run(s, 50, 100) // 先降档
    expect(s.quality).toBeGreaterThanOrEqual(1)
    // 再以 60fps 跑足够长的窗口数，应升回 0
    run(s, 1000 / 60, 1200)
    expect(s.quality).toBe(0)
    expect(s.isDegraded).toBe(false)
  })

  it('关闭自动降级时只观测不降档', () => {
    const s = new FrameStats()
    run(s, 100, 400, false)
    expect(s.quality).toBe(0)
    expect(s.isDegraded).toBe(false)
    // 但帧率仍然被记录
    expect(s.currentFps).toBeLessThan(20)
  })

  it('p95 反映最慢的那部分帧', () => {
    const s = new FrameStats()
    let now = 0
    // 先给一个基准帧，让窗口开始计时
    now += 16
    s.step(now, 16, true)
    // 18 个快帧 + 3 个慢帧：慢帧占 14%，超过 5% 分位，p95 必然落在慢帧区间
    for (let i = 0; i < 18; i++) {
      now += 16
      s.step(now, 16, true)
    }
    for (let i = 0; i < 3; i++) {
      now += 90
      s.step(now, 90, true)
    }
    // 上面最后一帧已经跨过 500ms 窗口并结算，p95 此刻已写入；
    // 再推一帧会开启新窗口并把 p95 覆盖成只含一帧的值，所以这里不再推进
    expect(s.frameTimeP95).toBeGreaterThan(16)
  })
})

describe('budgetFor', () => {
  it('档位越低保画质预算越低', () => {
    const full = budgetFor(0)
    const mid = budgetFor(1)
    const low = budgetFor(2)
    expect(full.particleScale).toBeGreaterThan(mid.particleScale)
    expect(mid.particleScale).toBeGreaterThan(low.particleScale)
  })

  it('最低档关掉所有昂贵特效', () => {
    const low = budgetFor(2)
    expect(low.allowBloom).toBe(false)
    expect(low.allowEnergyFlow).toBe(false)
    expect(low.allowDepth).toBe(false)
    expect(low.allowDecorative).toBe(false)
  })

  it('最高档全开', () => {
    const full = budgetFor(0)
    expect(full.allowBloom && full.allowEnergyFlow && full.allowDepth && full.allowDecorative).toBe(true)
  })
})
