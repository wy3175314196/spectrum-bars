import { describe, expect, it } from 'vitest'
import { shouldRevealOnSecondInstance } from '../../src/main/startup'

/**
 * 背景：开机时 Windows 可能先后拉起多个自启项（用户重复勾选、旧版本残留），
 * 每次都触发 Electron 的 second-instance。若无条件 show()，
 * 表现为"设了开机自启却开机就弹窗"—— 这正是曾经真实出现的 bug。
 */
describe('shouldRevealOnSecondInstance', () => {
  it('自启参数保持静默', () => {
    expect(shouldRevealOnSecondInstance(['electron.exe', '.', '--autostart'])).toBe(false)
  })

  it('无参数时唤出窗口', () => {
    expect(shouldRevealOnSecondInstance(['electron.exe', '.'])).toBe(true)
  })

  it('其它调试参数不受影响', () => {
    expect(shouldRevealOnSecondInstance(['electron.exe', '.', '--mock'])).toBe(true)
    expect(shouldRevealOnSecondInstance(['electron.exe', '.', '--dev'])).toBe(true)
  })

  it('自启参数与调试参数混用时仍保持静默', () => {
    expect(shouldRevealOnSecondInstance(['electron.exe', '.', '--autostart', '--mock'])).toBe(false)
  })

  it('打包后的 argv 形状不同也能识别', () => {
    expect(shouldRevealOnSecondInstance(['SpectrumBars.exe', '--autostart'])).toBe(false)
  })
})
