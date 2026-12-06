import { describe, expect, it } from 'vitest'
import { nextFrameTime } from '../../src/renderer/engine/frameTiming'

function countDraws(fps: number, seconds: number, limit: number, jitter = 0): number {
  const minInterval = limit > 0 ? 1000 / limit : 0
  let last = 0
  let drawn = 0
  const frames = Math.round(fps * seconds)
  for (let i = 1; i <= frames; i++) {
    const now = i * (1000 / fps) + (i % 2 === 0 ? -jitter : jitter)
    const next = nextFrameTime(now, last, minInterval)
    if (next !== null) {
      drawn++
      last = next
    }
  }
  return drawn
}

describe('nextFrameTime', () => {
  it('不限帧率时每帧都画', () => {
    expect(nextFrameTime(100, 90, 0)).toBe(100)
    expect(countDraws(144, 1, 0)).toBe(144)
  })

  it('60 上限在 144Hz 下稳定在每秒 60 帧', () => {
    expect(countDraws(144, 1, 60)).toBe(60)
  })

  it('60 上限在 60Hz 抖动下不丢帧', () => {
    expect(countDraws(60, 1, 60, 0.6)).toBe(60)
  })

  it('30 上限在 60Hz 下每两帧画一次', () => {
    expect(countDraws(60, 1, 30)).toBe(30)
  })

  it('30 上限在 144Hz 下接近每秒 30 帧', () => {
    const drawn = countDraws(144, 1, 30)
    expect(drawn).toBeGreaterThanOrEqual(29)
    expect(drawn).toBeLessThanOrEqual(31)
  })
})
