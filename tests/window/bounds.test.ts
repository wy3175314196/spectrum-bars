import { describe, expect, it } from 'vitest'
import { adaptiveBounds, pickDisplay } from '../../src/main/window/bounds'

const MIN = { width: 560, height: 280 }

/** 构造一个显示器（整屏 bounds，含任务栏区域） */
function screen(width: number, height: number, x = 0, y = 0) {
  return { bounds: { x, y, width, height } }
}

describe('adaptiveBounds', () => {
  it('铺满整个屏幕（含任务栏区域）', () => {
    const b = adaptiveBounds([screen(1920, 1040)], MIN)
    expect(b.width).toBe(1920)
    expect(b.height).toBe(1040)
    expect(b.x).toBe(0)
    expect(b.y).toBe(0)
  })

  it('4K 屏上尺寸跟着放大', () => {
    const b = adaptiveBounds([screen(2560, 1400)], MIN)
    expect(b.width).toBeGreaterThan(1900)
    expect(b.height).toBeGreaterThan(700)
  })

  it('小屏上也铺满工作区', () => {
    const b = adaptiveBounds([screen(1024, 600)], MIN)
    expect(b.width).toBe(1024)
    expect(b.height).toBe(600)
    expect(b.x).toBeGreaterThanOrEqual(0)
    expect(b.y).toBeGreaterThanOrEqual(0)
  })

  it('极小的屏也保证不小于最小尺寸', () => {
    const b = adaptiveBounds([screen(600, 300)], MIN)
    expect(b.width).toBeGreaterThanOrEqual(MIN.width)
    expect(b.height).toBeGreaterThanOrEqual(MIN.height)
  })

  it('多显示器时始终在主屏居中', () => {
    const primary = screen(1920, 1040)
    const secondary = screen(1280, 1024, 1920, 0)
    const b = adaptiveBounds([primary, secondary], MIN)
    expect(b.x + b.width / 2).toBeCloseTo(960, 0)
  })

  it('主屏带偏移时居中也要带上偏移', () => {
    const b = adaptiveBounds([screen(1600, 900, 100, 50)], MIN)
    expect(b.x).toBeGreaterThanOrEqual(100)
    expect(b.y).toBeGreaterThanOrEqual(50)
    expect(b.x + b.width / 2).toBeCloseTo(100 + 800, 0)
  })

  it('没有显示器信息时给安全默认值', () => {
    const b = adaptiveBounds([], MIN)
    expect(b.width).toBeGreaterThan(0)
    expect(b.height).toBeGreaterThan(0)
    expect(Number.isFinite(b.x)).toBe(true)
  })
})

describe('占屏比例', () => {
  it('比例为 1 时铺满工作区', () => {
    const b = adaptiveBounds([screen(1920, 1040)], MIN, 1)
    expect(b.width).toBe(1920)
    expect(b.height).toBe(1040)
  })

  it('比例小于 1 时按比例缩小并保持居中', () => {
    const b = adaptiveBounds([screen(1920, 1040)], MIN, 0.5)
    expect(b.width).toBe(960)
    expect(b.height).toBe(520)
    expect(b.x).toBe(Math.round((1920 - 960) / 2))
    expect(b.y).toBe(Math.round((1040 - 520) / 2))
  })

  it('比例过小也不会低于窗口最小尺寸', () => {
    const b = adaptiveBounds([screen(1920, 1040)], MIN, 0.01)
    expect(b.width).toBeGreaterThanOrEqual(MIN.width)
    expect(b.height).toBeGreaterThanOrEqual(MIN.height)
  })

  it('比例超过 1 时被夹到铺满', () => {
    const b = adaptiveBounds([screen(1920, 1040)], MIN, 2)
    expect(b.width).toBe(1920)
  })
})

describe('pickDisplay', () => {
  const primary = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }
  const second = { id: 2, bounds: { x: 1920, y: 0, width: 2560, height: 1440 } }

  it('null 表示主屏', () => {
    expect(pickDisplay([primary, second], null, primary)).toBe(primary)
  })

  it('按 id 选中另一块屏', () => {
    expect(pickDisplay([primary, second], 2, primary)).toBe(second)
  })

  it('选中的屏已经拔掉时回退主屏', () => {
    expect(pickDisplay([primary], 2, primary)).toBe(primary)
  })

  it('选中的屏决定了窗口位置', () => {
    const target = pickDisplay([primary, second], 2, primary)
    const b = adaptiveBounds([target], MIN, 1)
    expect(b.x).toBe(1920)
    expect(b.width).toBe(2560)
  })
})
