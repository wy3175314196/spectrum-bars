import { describe, expect, it } from 'vitest'
import {
  cloneAppearance,
  createPreset,
  DEFAULT_SETTINGS,
  mergePresetList,
  mergeSettings,
  PRESET_LIMITS,
  snapshotCustom
} from '../../src/shared/settings'
import { parsePresetFile, parseSettings } from '../../src/shared/settingsSchema'

describe('预设默认值与旧配置兼容', () => {
  it('默认没有预设，也没有套主题前的快照', () => {
    expect(DEFAULT_SETTINGS.presets).toEqual({ list: [], activeId: null, custom: null })
  })

  it('没有 presets 字段的旧配置照常读取', () => {
    const parsed = parseSettings({ version: 1, appearance: { barWidth: 9 } })
    expect(parsed.presets).toEqual(DEFAULT_SETTINGS.presets)
    expect(parsed.appearance.barWidth).toBe(9)
  })

  it('非法 presets 整块回落到默认，不影响外观', () => {
    const parsed = parseSettings({ presets: 'nope', appearance: { barWidth: 9 } })
    expect(parsed.presets).toEqual(DEFAULT_SETTINGS.presets)
    expect(parsed.appearance.barWidth).toBe(9)
  })
})

describe('预设列表校验', () => {
  it('坏条目被丢弃，好条目保留', () => {
    const good = createPreset('我的风格', DEFAULT_SETTINGS.appearance, 'p_good')
    const parsed = parseSettings({
      presets: { list: [good, { name: '缺 id' }, 42, null, { id: 'p_bad', name: 5, appearance: 'x' }] }
    })
    expect(parsed.presets.list.map(p => p.id)).toEqual(['p_good', 'p_bad'])
    // 外观非法的条目不会让整条预设消失，而是回落到默认外观
    expect(parsed.presets.list[1].appearance.shape).toBe(DEFAULT_SETTINGS.appearance.shape)
  })

  it('列表超过上限被截断', () => {
    const many = Array.from({ length: PRESET_LIMITS.listMax + 6 }, (_, i) =>
      createPreset(`p${i}`, DEFAULT_SETTINGS.appearance, `p_${i}`)
    )
    expect(parseSettings({ presets: { list: many } }).presets.list).toHaveLength(PRESET_LIMITS.listMax)
  })

  it('预设名被截断到上限', () => {
    const entry = createPreset('一'.repeat(60), DEFAULT_SETTINGS.appearance, 'p_long')
    expect(entry.name).toHaveLength(PRESET_LIMITS.nameMax)
  })

  it('空名字回落成默认名', () => {
    expect(createPreset('   ', DEFAULT_SETTINGS.appearance, 'p_empty').name).toBe('未命名预设')
  })
})

describe('套用预设与修改标记', () => {
  it('套用预设后标记为使用中', () => {
    const entry = createPreset('风格 A', DEFAULT_SETTINGS.appearance, 'p_a')
    const base = mergeSettings(DEFAULT_SETTINGS, { presets: { list: [entry] } })
    const applied = mergeSettings(base, {
      appearance: cloneAppearance(entry.appearance),
      presets: { activeId: 'p_a' }
    })
    expect(applied.presets.activeId).toBe('p_a')
  })

  it('套用之后手动改外观，标记自动取消', () => {
    const entry = createPreset('风格 A', DEFAULT_SETTINGS.appearance, 'p_a')
    const base = mergeSettings(DEFAULT_SETTINGS, {
      presets: { list: [entry], activeId: 'p_a' }
    })
    const tweaked = mergeSettings(base, { appearance: { barWidth: 12 } })
    expect(tweaked.presets.activeId).toBeNull()
    expect(tweaked.presets.list).toHaveLength(1)
  })

  it('改音频或歌词不会取消预设标记', () => {
    const base = mergeSettings(DEFAULT_SETTINGS, { presets: { activeId: 'p_a' } })
    const next = mergeSettings(base, { audio: { gainDb: 6 }, lyrics: { fontSize: 30 } })
    expect(next.presets.activeId).toBe('p_a')
  })

  it('保存的预设是深拷贝：之后改当前外观不影响它', () => {
    const entry = createPreset('风格', DEFAULT_SETTINGS.appearance, 'p_copy')
    entry.appearance.gradient.stops[0] = '#000000'
    expect(DEFAULT_SETTINGS.appearance.gradient.stops[0]).not.toBe('#000000')
  })
})

describe('套主题前的自定义快照', () => {
  it('快照抹掉主题标记', () => {
    const themed = mergeSettings(DEFAULT_SETTINGS, { appearance: { theme: 'nebula', barWidth: 11 } })
    const snap = snapshotCustom(themed.appearance)
    expect(snap.theme).toBeNull()
    expect(snap.barWidth).toBe(11)
  })

  it('快照不与原对象共享引用', () => {
    const snap = snapshotCustom(DEFAULT_SETTINGS.appearance)
    snap.gradient.stops.push('#123456')
    expect(DEFAULT_SETTINGS.appearance.gradient.stops).toHaveLength(6)
  })

  it('快照可以写回设置并被完整保留', () => {
    const custom = mergeSettings(DEFAULT_SETTINGS, { appearance: { barWidth: 13, shape: 'radial' } })
    const withSnap = mergeSettings(custom, { presets: { custom: snapshotCustom(custom.appearance) } })
    const roundTrip = parseSettings(JSON.parse(JSON.stringify(withSnap)))
    expect(roundTrip.presets.custom?.barWidth).toBe(13)
    expect(roundTrip.presets.custom?.shape).toBe('radial')
    expect(roundTrip.presets.custom?.theme).toBeNull()
  })
})

describe('导入导出', () => {
  it('解析 { presets: [...] } 形状', () => {
    const entry = createPreset('导入的', DEFAULT_SETTINGS.appearance, 'p_in')
    expect(parsePresetFile({ kind: 'spectrum-bars-presets', version: 1, presets: [entry] })).toHaveLength(1)
  })

  it('解析裸数组形状', () => {
    const entry = createPreset('导入的', DEFAULT_SETTINGS.appearance, 'p_in')
    expect(parsePresetFile([entry])).toHaveLength(1)
  })

  it('读不出内容时返回空数组而不是抛错', () => {
    expect(parsePresetFile(null)).toEqual([])
    expect(parsePresetFile('broken')).toEqual([])
    expect(parsePresetFile({})).toEqual([])
    expect(parsePresetFile({ presets: 'x' })).toEqual([])
  })

  it('合并列表：同 id 覆盖，新 id 追加', () => {
    const a = createPreset('A', DEFAULT_SETTINGS.appearance, 'p_a')
    const b = createPreset('B', DEFAULT_SETTINGS.appearance, 'p_b')
    const a2 = createPreset('A2', DEFAULT_SETTINGS.appearance, 'p_a')
    const merged = mergePresetList([a, b], [a2, createPreset('C', DEFAULT_SETTINGS.appearance, 'p_c')])
    expect(merged.map(p => p.id)).toEqual(['p_a', 'p_b', 'p_c'])
    expect(merged[0].name).toBe('A2')
  })
})
