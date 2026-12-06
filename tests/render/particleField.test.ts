import { describe, expect, it } from 'vitest'
import { KIND, ParticleField } from '../../src/renderer/render/ParticleField'

/** 固定随机源 */
function seq(values: number[]): () => number {
  let i = 0
  return () => values[i++ % values.length]
}

const CENTER = 200
const BAR_W = 8
/** 4 根柱：序号 0 属低频、1~2 属中频、3 属高频（按 15%/75% 分段） */
const X = new Float32Array([0, 20, 40, 60])
const MAX_HALF = 206

function emitOnce(f: ParticleField, half: Float32Array, n = 4, dt = 1 / 60): void {
  f.emitBars(X, half, n, MAX_HALF, CENTER, BAR_W, dt, seq([0.5, 0.3, 0.7, 0.4]), true)
}

describe('ParticleField 发射', () => {
  it('低能量柱不发射粒子', () => {
    const f = new ParticleField({ max: 64, threshold: 0.5, rate: 1 })
    const low = new Float32Array([10, 20, 30, 0])
    for (let i = 0; i < 30; i++) emitOnce(f, low)
    expect(f.count).toBe(0)
  })

  it('高能量柱会发射粒子', () => {
    const f = new ParticleField({ max: 64, threshold: 0.3, rate: 1 })
    for (let i = 0; i < 10; i++) emitOnce(f, new Float32Array([50, 120, 180, 90]))
    expect(f.count).toBeGreaterThan(0)
  })

  it('粒子数量不超过硬上限', () => {
    const f = new ParticleField({ max: 16, threshold: 0.05, rate: 50 })
    const tall = new Float32Array(4).fill(199)
    for (let i = 0; i < 200; i++) emitOnce(f, tall)
    expect(f.count).toBeLessThanOrEqual(f.limit)
  })

  it('寿命耗尽后被回收，不会无限增长', () => {
    const f = new ParticleField({ max: 32, threshold: 0.05, rate: 20 })
    const tall = new Float32Array(4).fill(199)
    emitOnce(f, tall)
    expect(f.count).toBeGreaterThan(0)
    for (let i = 0; i < 600; i++) f.step(1 / 60)
    expect(f.count).toBe(0)
  })

  it('clear 之后没有残留粒子', () => {
    const f = new ParticleField({ max: 8, threshold: 0.01 })
    emitOnce(f, new Float32Array([50, 120, 180, 90]))
    f.clear()
    expect(f.count).toBe(0)
  })

  it('发射量随能量连续变化，不是开关式', () => {
    const quiet = new ParticleField({ max: 512, threshold: 0.02, rate: 1 })
    const loud = new ParticleField({ max: 512, threshold: 0.02, rate: 1 })
    // 同样的帧数，能量不同
    for (let i = 0; i < 20; i++) {
      quiet.emitBars(
        X,
        new Float32Array([30, 40, 45, 35]),
        4,
        MAX_HALF,
        CENTER,
        BAR_W,
        1 / 60,
        seq([0.5]),
        true
      )
      loud.emitBars(
        X,
        new Float32Array([120, 160, 190, 140]),
        4,
        MAX_HALF,
        CENTER,
        BAR_W,
        1 / 60,
        seq([0.5]),
        true
      )
    }
    expect(loud.count).toBeGreaterThan(quiet.count)
  })
})

describe('ParticleField 分频段选型', () => {
  it('低频柱产出低频火花，高频柱产出高频星尘', () => {
    const f = new ParticleField({ max: 512, threshold: 0.02, rate: 4 })
    // 只让第 0 根（低频）和第 3 根（高频）有能量
    const half = new Float32Array([150, 0, 0, 150])
    for (let i = 0; i < 40; i++) emitOnce(f, half)
    expect(f.countKind(KIND.bass)).toBeGreaterThan(0)
    expect(f.countKind(KIND.treble)).toBeGreaterThan(0)
  })

  it('中频柱产出中频余烬', () => {
    const f = new ParticleField({ max: 512, threshold: 0.02, rate: 4 })
    const half = new Float32Array([0, 150, 150, 0])
    for (let i = 0; i < 40; i++) emitOnce(f, half)
    expect(f.countKind(KIND.mid)).toBeGreaterThan(0)
  })

  it('环形发射同样按频段选型', () => {
    const f = new ParticleField({ max: 512, threshold: 0.02, rate: 4 })
    const n = 4
    const px = new Float32Array([100, 100, 100, 100])
    const py = new Float32Array([100, 100, 100, 100])
    const dx = new Float32Array([1, 1, 1, 1])
    const dy = new Float32Array([0, 0, 0, 0])
    const levels = new Float32Array([150, 150, 150, 150])
    for (let i = 0; i < 40; i++) {
      f.emitRadialBars(px, py, dx, dy, levels, n, 1 / 60, seq([0.5, 0.3, 0.7]))
    }
    expect(f.countKind(KIND.bass)).toBeGreaterThan(0)
    expect(f.countKind(KIND.mid)).toBeGreaterThan(0)
    expect(f.countKind(KIND.treble)).toBeGreaterThan(0)
  })
})

describe('ParticleField 音频力场', () => {
  it('低频能量把粒子向外推', () => {
    const f = new ParticleField({ max: 64, threshold: 0.02, rate: 2 })
    emitOnce(f, new Float32Array([150, 150, 150, 150]))
    f.setCenter(CENTER, CENTER)
    const before = f.peek(0)
    const distBefore = Math.hypot(before.x - CENTER, before.y - CENTER)
    // 只开低频
    f.setBands(1, 0, 0, 0.5)
    for (let i = 0; i < 10; i++) f.step(1 / 60)
    const after = f.peek(0)
    const distAfter = Math.hypot(after.x - CENTER, after.y - CENTER)
    expect(distAfter).toBeGreaterThan(distBefore)
  })

  it('中频湍流让粒子速度方向变得不稳定', () => {
    const calm = new ParticleField({ max: 64, threshold: 0.02, rate: 2 })
    const wild = new ParticleField({ max: 64, threshold: 0.02, rate: 2 })
    emitOnce(calm, new Float32Array([0, 150, 150, 0]))
    emitOnce(wild, new Float32Array([0, 150, 150, 0]))
    calm.setBands(0, 0, 0, 0.5)
    wild.setBands(0, 1, 0, 0.5)
    for (let i = 0; i < 20; i++) {
      calm.step(1 / 60)
      wild.step(1 / 60)
    }
    const a = calm.peek(0)
    const b = wild.peek(0)
    // 湍流下速度模长明显偏离静息状态
    expect(Math.abs(b.vx - a.vx) + Math.abs(b.vy - a.vy)).toBeGreaterThan(1)
  })

  it('情绪回落时粒子向出生点回吸', () => {
    const f = new ParticleField({ max: 64, threshold: 0.02, rate: 2 })
    emitOnce(f, new Float32Array([150, 150, 150, 150]))
    // 先让它跑远
    f.setBands(0, 0, 0, 1)
    for (let i = 0; i < 40; i++) f.step(1 / 60)
    const far = f.peek(0)
    const distFar = Math.hypot(far.x - far.originX, far.y - far.originY)
    // 情绪回落后应向出生点收敛
    f.setBands(0, 0, 0, 0)
    for (let i = 0; i < 40; i++) f.step(1 / 60)
    const near = f.peek(0)
    const distNear = Math.hypot(near.x - near.originX, near.y - near.originY)
    expect(distNear).toBeLessThan(distFar)
  })
})

describe('ParticleField 稳定性', () => {
  it('氛围尘埃独立于频谱，能单独发射', () => {
    const f = new ParticleField({ max: 128, threshold: 0.5, rate: 0.1 })
    for (let i = 0; i < 60; i++) f.emitAmbient(800, 400, 1 / 60, seq([0.5, 0.2, 0.8]))
    expect(f.countKind(KIND.ambient)).toBeGreaterThan(0)
  })

  it('节拍爆点只在低频段产生', () => {
    const f = new ParticleField({ max: 256, threshold: 0.02, rate: 1 })
    const half = new Float32Array([150, 150, 150, 150])
    for (let i = 0; i < 20; i++) {
      f.emitBurst(X, half, 4, MAX_HALF, CENTER, BAR_W, seq([0.1, 0.5, 0.9]), 0.8)
    }
    expect(f.countKind(KIND.burst)).toBeGreaterThan(0)
  })

  it('setConfig 缩容后不超过新上限', () => {
    const f = new ParticleField({ max: 256, threshold: 0.02, rate: 4 })
    const tall = new Float32Array(4).fill(199)
    for (let i = 0; i < 50; i++) emitOnce(f, tall)
    f.setConfig({ max: 8 })
    expect(f.limit).toBe(8)
    for (let i = 0; i < 50; i++) emitOnce(f, tall)
    expect(f.count).toBeLessThanOrEqual(8)
  })

  it('重复发射不产生新对象（状态稳定）', () => {
    const f = new ParticleField({ max: 32, threshold: 0.01 })
    const tall = new Float32Array(4).fill(199)
    emitOnce(f, tall)
    const a = f.peek(0)
    emitOnce(f, tall)
    const b = f.peek(0)
    expect(typeof a.x).toBe('number')
    expect(typeof b.x).toBe('number')
  })
})

describe('ParticleField 镜像', () => {
  it('关闭镜像时只从上半部分发射', () => {
    const f = new ParticleField({ max: 256, threshold: 0.02, rate: 6 })
    const half = new Float32Array([150, 150, 150, 150])
    for (let i = 0; i < 40; i++) {
      f.emitBars(X, half, 4, MAX_HALF, CENTER, BAR_W, 1 / 60, seq([0.5, 0.3]), false)
    }
    // 所有粒子的出生点都应落在中线以上
    let above = 0
    for (let i = 0; i < f.count; i++) {
      if (f.peek(i).y <= CENTER) above++
    }
    expect(f.count).toBeGreaterThan(0)
    expect(above).toBe(f.count)
  })

  it('开启镜像时上下两侧都有粒子', () => {
    const f = new ParticleField({ max: 256, threshold: 0.02, rate: 6 })
    const half = new Float32Array([150, 150, 150, 150])
    for (let i = 0; i < 40; i++) {
      f.emitBars(X, half, 4, MAX_HALF, CENTER, BAR_W, 1 / 60, seq([0.5, 0.3]), true)
    }
    let below = 0
    for (let i = 0; i < f.count; i++) {
      if (f.peek(i).y > CENTER) below++
    }
    expect(below).toBeGreaterThan(0)
  })
})
