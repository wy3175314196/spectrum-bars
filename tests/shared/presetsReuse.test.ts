import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/shared/settings'
import { parseSettings } from '../../src/shared/settingsSchema'

describe('parseSettings 的预设沿用', () => {
  it('传入 presets 时原样沿用，不重跑预设校验', () => {
    const presets = {
      list: [{ id: 'a', name: '我的预设', appearance: DEFAULT_SETTINGS.appearance }],
      activeId: 'a',
      custom: null
    }
    const parsed = parseSettings({ audio: { gainDb: 999 } }, presets)
    // 其它部分照常校验、夹取
    expect(parsed.audio.gainDb).toBeLessThanOrEqual(24)
    // 预设是同一个引用：调用方手里那份已经校验过
    expect(parsed.presets).toBe(presets)
  })

  it('不传 presets 时仍然校验并清洗预设列表', () => {
    const parsed = parseSettings({ presets: { list: [{ id: '', name: 'x' }, 'junk'] } })
    expect(parsed.presets.list).toEqual([])
  })

  it('沿用预设不影响空输入兜底', () => {
    const presets = { list: [], activeId: null, custom: null }
    expect(parseSettings(null, presets).presets).toBe(presets)
  })
})
