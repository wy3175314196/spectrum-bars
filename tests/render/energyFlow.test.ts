import { describe, expect, it } from 'vitest'
import { Effects } from '../../src/renderer/render/Effects'

/** 只记录调用次数的假画布：流光只用到渐变、save/restore 与 fillRect */
function fakeCtx() {
  const calls = { fillRect: 0 }
  const ctx = {
    calls,
    createLinearGradient: () => ({ addColorStop: () => undefined }),
    save: () => undefined,
    restore: () => undefined,
    fillRect: () => {
      calls.fillRect++
    },
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: ''
  }
  return ctx as unknown as CanvasRenderingContext2D & { calls: { fillRect: number } }
}

describe('能量流光随机出现', () => {
  it('不是每根柱每一帧都画：既有出现的周期，也有空着的周期', () => {
    const effects = new Effects()
    const ctx = fakeCtx()
    let drawn = 0
    const samples = 240
    for (let i = 0; i < samples; i++) {
      effects.tick(0.05)
      ctx.calls.fillRect = 0
      effects.drawEnergyFlow(ctx, 0, 0, 10, 120, '#ffffff', i * 0.37, 1)
      if (ctx.calls.fillRect > 0) drawn++
    }
    expect(drawn).toBeGreaterThan(0)
    expect(drawn).toBeLessThan(samples)
  })

  it('同一时刻不同柱的相位不同，出现与否也不同', () => {
    const effects = new Effects()
    for (let i = 0; i < 20; i++) effects.tick(0.05)
    let drawn = 0
    for (let i = 0; i < 60; i++) {
      const ctx = fakeCtx()
      effects.drawEnergyFlow(ctx, 0, 0, 10, 120, '#ffffff', i * 0.173, 1)
      if (ctx.calls.fillRect > 0) drawn++
    }
    expect(drawn).toBeGreaterThan(0)
    expect(drawn).toBeLessThan(60)
  })

  it('太矮的柱不画流光', () => {
    const effects = new Effects()
    const ctx = fakeCtx()
    effects.tick(0.1)
    effects.drawEnergyFlow(ctx, 0, 0, 10, 3, '#ffffff', 0.5, 1)
    expect(ctx.calls.fillRect).toBe(0)
  })
})
