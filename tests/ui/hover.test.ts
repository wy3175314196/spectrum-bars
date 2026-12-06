import { describe, expect, it } from 'vitest'
import { inTitleHotStrip, TITLE_HOT_STRIP } from '../../src/renderer/ui/hover'

describe('inTitleHotStrip', () => {
  it('顶部热区内返回 true', () => {
    expect(inTitleHotStrip(0, 460)).toBe(true)
    expect(inTitleHotStrip(TITLE_HOT_STRIP, 460)).toBe(true)
  })

  it('热区之外返回 false', () => {
    expect(inTitleHotStrip(TITLE_HOT_STRIP + 1, 460)).toBe(false)
    expect(inTitleHotStrip(300, 460)).toBe(false)
  })

  it('窗口很矮时热区按比例收缩，不会占满整窗', () => {
    // 高度 100 时热区上限是 25
    expect(inTitleHotStrip(30, 100)).toBe(false)
    expect(inTitleHotStrip(10, 100)).toBe(true)
  })

  it('非法坐标不误判', () => {
    expect(inTitleHotStrip(-5, 460)).toBe(false)
    expect(inTitleHotStrip(10, 0)).toBe(false)
  })
})
