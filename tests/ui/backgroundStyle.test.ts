import { describe, expect, it } from 'vitest'
import { backgroundStyle } from '../../src/renderer/ui/background'

/**
 * 背景已固定为完全透明：项目是贴在桌面上的部件，
 * 任何底色都会盖住壁纸，所以不再提供 solid / glass 分支。
 */
describe('backgroundStyle', () => {
  it('永远返回完全透明', () => {
    const style = backgroundStyle()
    expect(style.bg).toBe('transparent')
  })

  it('不做任何模糊', () => {
    expect(backgroundStyle().blur).toBe('0px')
  })

  it('不做饱和度增强', () => {
    expect(backgroundStyle().saturate).toBe('100%')
  })

  it('多次调用结果稳定', () => {
    expect(backgroundStyle()).toEqual(backgroundStyle())
  })
})
