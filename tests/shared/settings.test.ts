import { describe, expect, it } from 'vitest'
import {
  BACKGROUND_MODES,
  DEFAULT_SETTINGS,
  gradientEnds,
  LIMITS,
  mergeSettings,
  PALETTES,
  paletteColors,
  STOP_LIMITS
} from '../../src/shared/settings'
import { parseSettings } from '../../src/shared/settingsSchema'

describe('parseSettings', () => {
  it('空输入得到默认设置', () => {
    expect(parseSettings({})).toEqual(DEFAULT_SETTINGS)
  })

  it('默认设置可以无损往返', () => {
    expect(parseSettings(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)))).toEqual(DEFAULT_SETTINGS)
  })

  it('非法字段回落到默认值，越界数值被夹取', () => {
    const parsed = parseSettings({
      version: 99,
      appearance: { barWidth: 999, barGap: 'x', gradient: { left: 'red' } },
      audio: { fftSize: 3000, minFreq: -5 },
      system: 'nope'
    })
    expect(parsed.version).toBe(1)
    expect(parsed.appearance.barWidth).toBe(LIMITS.barWidth.max)
    expect(parsed.appearance.barGap).toBe(DEFAULT_SETTINGS.appearance.barGap)
    expect(parsed.appearance.gradient.stops).toEqual(DEFAULT_SETTINGS.appearance.gradient.stops)
    expect(parsed.audio.fftSize).toBe(DEFAULT_SETTINGS.audio.fftSize)
    expect(parsed.audio.minFreq).toBe(LIMITS.minFreq.min)
    expect(parsed.system).toEqual(DEFAULT_SETTINGS.system)
  })

  it('非对象输入不抛错', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings('broken')).toEqual(DEFAULT_SETTINGS)
    expect(parseSettings(42)).toEqual(DEFAULT_SETTINGS)
  })
})

describe('背景三态', () => {
  it('默认是 transparent', () => {
    expect(DEFAULT_SETTINGS.appearance.background.mode).toBe('transparent')
    expect(parseSettings({}).appearance.background.mode).toBe('transparent')
  })

  it('三档都能无损往返', () => {
    for (const mode of BACKGROUND_MODES) {
      const parsed = parseSettings({ appearance: { background: { mode } } })
      expect(parsed.appearance.background.mode).toBe(mode)
    }
  })

  it('非法 mode 回落到默认值，其余字段不受影响', () => {
    const parsed = parseSettings({
      appearance: { background: { mode: 'frosted', blur: 48, tintOpacity: 0.8 } }
    })
    expect(parsed.appearance.background.mode).toBe('transparent')
    expect(parsed.appearance.background.blur).toBe(48)
    expect(parsed.appearance.background.tintOpacity).toBe(0.8)
  })

  it('旧的 enabled 字段被忽略，不影响解析', () => {
    const parsed = parseSettings({ appearance: { glass: { enabled: false } } })
    expect(parsed.appearance.background).toEqual(DEFAULT_SETTINGS.appearance.background)
  })

  it('切档不会把 blur / tintOpacity 清零', () => {
    const base = mergeSettings(DEFAULT_SETTINGS, {
      appearance: { background: { blur: 36, tintOpacity: 0.7 } }
    })
    for (const mode of BACKGROUND_MODES) {
      const next = mergeSettings(base, { appearance: { background: { mode } } })
      expect(next.appearance.background.mode).toBe(mode)
      expect(next.appearance.background.blur).toBe(36)
      expect(next.appearance.background.tintOpacity).toBe(0.7)
    }
  })

  it('只改 mode 时其他外观字段保持不变', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, { appearance: { background: { mode: 'solid' } } })
    expect(next.appearance.barWidth).toBe(DEFAULT_SETTINGS.appearance.barWidth)
    expect(next.appearance.gradient).toEqual(DEFAULT_SETTINGS.appearance.gradient)
  })
})

describe('窗口记忆与常驻开关', () => {
  it('默认置顶与穿透都开启，位置为空', () => {
    expect(DEFAULT_SETTINGS.system.alwaysOnTop).toBe(true)
    expect(DEFAULT_SETTINGS.system.mousePassthrough).toBe(true)
    expect(DEFAULT_SETTINGS.system.windowBounds).toBeNull()
  })

  it('保存的位置可以无损往返', () => {
    const bounds = { x: 120, y: 60, width: 900, height: 320 }
    const parsed = parseSettings({ system: { windowBounds: bounds } })
    expect(parsed.system.windowBounds).toEqual(bounds)
  })

  it('非法位置整块回落为 null', () => {
    const parsed = parseSettings({ system: { windowBounds: { x: 'a', y: 1, width: 2, height: 3 } } })
    expect(parsed.system.windowBounds).toBeNull()
  })

  it('位置尺寸被夹取到合法区间', () => {
    const parsed = parseSettings({
      system: { windowBounds: { x: 0, y: 0, width: 10, height: 10 } }
    })
    expect(parsed.system.windowBounds?.width).toBe(LIMITS.windowWidth.min)
    expect(parsed.system.windowBounds?.height).toBe(LIMITS.windowHeight.min)
  })

  it('坐标超界被夹取', () => {
    const parsed = parseSettings({
      system: { windowBounds: { x: 99999, y: -99999, width: 900, height: 300 } }
    })
    expect(parsed.system.windowBounds?.x).toBe(LIMITS.windowCoord.max)
    expect(parsed.system.windowBounds?.y).toBe(LIMITS.windowCoord.min)
  })

  it('可以把位置显式清为 null', () => {
    const withBounds = mergeSettings(DEFAULT_SETTINGS, {
      system: { windowBounds: { x: 1, y: 2, width: 900, height: 300 } }
    })
    const cleared = mergeSettings(withBounds, { system: { windowBounds: null } })
    expect(cleared.system.windowBounds).toBeNull()
  })

  it('只改置顶不影响穿透与位置', () => {
    const base = mergeSettings(DEFAULT_SETTINGS, {
      system: { windowBounds: { x: 5, y: 6, width: 900, height: 300 } }
    })
    const next = mergeSettings(base, { system: { alwaysOnTop: false } })
    expect(next.system.alwaysOnTop).toBe(false)
    expect(next.system.mousePassthrough).toBe(true)
    expect(next.system.windowBounds).toEqual({ x: 5, y: 6, width: 900, height: 300 })
  })
})

describe('频谱粒子设置', () => {
  it('默认开启，强度 0.5，形态倍率全部为 1', () => {
    expect(DEFAULT_SETTINGS.appearance.particles).toEqual({
      enabled: true,
      intensity: 0.5,
      // 形态倍率的中性值是 1：不调时保持基准手感
      size: 1,
      speed: 1,
      life: 1,
      spread: 1,
      gravity: 1,
      lum: 1
    })
  })

  it('形态倍率可以单独调整且互不影响', () => {
    const parsed = parseSettings({
      appearance: { particles: { size: 2.5, gravity: -1 } }
    } as never)
    expect(parsed.appearance.particles.size).toBe(2.5)
    expect(parsed.appearance.particles.gravity).toBe(-1)
    // 没写的项保持默认
    expect(parsed.appearance.particles.speed).toBe(1)
  })

  it('粒子类型由频段自动决定，不再有全局风格设置', () => {
    // 旧的 particles.style 已移除：低频=火花、中频=余烬、高频=星尘，
    // 由柱所属频段在渲染层自动选择，用户无需也无法全局指定。
    const parsed = parseSettings({ appearance: { particles: { style: 'ember' } } })
    expect('style' in parsed.appearance.particles).toBe(false)
  })

  it('非法值回落到默认', () => {
    const parsed = parseSettings({ appearance: { particles: { enabled: 'yes', intensity: 'x' } } })
    expect(parsed.appearance.particles).toEqual(DEFAULT_SETTINGS.appearance.particles)
  })

  it('强度被夹取到 0..1', () => {
    expect(
      parseSettings({ appearance: { particles: { intensity: 5 } } }).appearance.particles.intensity
    ).toBe(1)
    expect(
      parseSettings({ appearance: { particles: { intensity: -3 } } }).appearance.particles.intensity
    ).toBe(0)
  })

  it('可以关闭粒子且不影响其他外观字段', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, { appearance: { particles: { enabled: false } } })
    expect(next.appearance.particles.enabled).toBe(false)
    expect(next.appearance.particles.intensity).toBe(0.5)
    expect(next.appearance.barWidth).toBe(DEFAULT_SETTINGS.appearance.barWidth)
  })
})

describe('调色板', () => {
  it('默认是极光', () => {
    expect(DEFAULT_SETTINGS.appearance.gradient.palette).toBe('aurora')
  })

  it('每个预设都能取到三色', () => {
    for (const p of PALETTES) {
      const colors = paletteColors(p.id)
      expect(colors).not.toBeNull()
      expect(colors?.stops).toEqual([...p.stops])
      expect(colors?.edge).toBe(p.edge)
    }
  })

  it('custom 取不到预设色', () => {
    expect(paletteColors('custom')).toBeNull()
  })

  it('非法 palette 回落到默认', () => {
    const parsed = parseSettings({ appearance: { gradient: { palette: 'nope' } } })
    expect(parsed.appearance.gradient.palette).toBe('aurora')
  })

  it('预设颜色都是合法 6 位 HEX', () => {
    for (const p of PALETTES) {
      for (const c of [...p.stops, p.edge]) {
        expect(c).toMatch(/^#[0-9a-fA-F]{6}$/)
      }
    }
  })

  it('切换调色板不会影响其他外观字段', () => {
    const p = PALETTES[3]
    const next = mergeSettings(DEFAULT_SETTINGS, {
      appearance: { gradient: { palette: p.id, stops: [...p.stops], edge: p.edge } }
    })
    expect(next.appearance.gradient.palette).toBe(p.id)
    expect(next.appearance.barWidth).toBe(DEFAULT_SETTINGS.appearance.barWidth)
    expect(next.appearance.effects).toEqual(DEFAULT_SETTINGS.appearance.effects)
  })
})

describe('随音乐情绪调节', () => {
  it('默认开启', () => {
    expect(DEFAULT_SETTINGS.appearance.effects.adaptive).toBe(true)
  })

  it('可以关闭且不影响其他特效字段', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, { appearance: { effects: { adaptive: false } } })
    expect(next.appearance.effects.adaptive).toBe(false)
    expect(next.appearance.effects.bloom).toBe(DEFAULT_SETTINGS.appearance.effects.bloom)
    expect(next.appearance.effects.intensity).toBe(DEFAULT_SETTINGS.appearance.effects.intensity)
  })

  it('非法值回落到默认', () => {
    const parsed = parseSettings({ appearance: { effects: { adaptive: 'yes' } } })
    expect(parsed.appearance.effects.adaptive).toBe(true)
  })
})

describe('多色标渐变', () => {
  it('默认六个色标', () => {
    expect(DEFAULT_SETTINGS.appearance.gradient.stops).toHaveLength(6)
  })

  it('每套预设都是六个色标', () => {
    for (const p of PALETTES) {
      expect(p.stops).toHaveLength(6)
    }
  })

  it('可以增到 8 个色标', () => {
    const stops = ['#111111', '#222222', '#333333', '#444444', '#555555', '#666666', '#777777', '#888888']
    const parsed = parseSettings({ appearance: { gradient: { stops } } })
    expect(parsed.appearance.gradient.stops).toEqual(stops)
  })

  it('超过 8 个被截断', () => {
    const stops = Array.from({ length: 12 }, (_, i) => `#${String(i).repeat(6).slice(0, 6)}`)
    const parsed = parseSettings({ appearance: { gradient: { stops } } })
    expect(parsed.appearance.gradient.stops.length).toBe(STOP_LIMITS.max)
  })

  it('少于 2 个回落默认', () => {
    const parsed = parseSettings({ appearance: { gradient: { stops: ['#ffffff'] } } })
    expect(parsed.appearance.gradient.stops).toEqual(DEFAULT_SETTINGS.appearance.gradient.stops)
  })

  it('非法 HEX 逐项回落到默认色，不丢整组色标', () => {
    const parsed = parseSettings({ appearance: { gradient: { stops: ['red', 'blue'] } } })
    const def = DEFAULT_SETTINGS.appearance.gradient.stops[0]
    expect(parsed.appearance.gradient.stops).toEqual([def, def])
  })

  it('所有预设的色标都是合法 HEX', () => {
    for (const p of PALETTES) {
      expect(p.stops.length).toBeGreaterThanOrEqual(2)
      for (const c of p.stops) expect(c).toMatch(/^#[0-9a-fA-F]{6}$/)
    }
  })

  it('gradientEnds 取首尾色', () => {
    const ends = gradientEnds({
      palette: 'custom',
      stops: ['#ff0000', '#00ff00', '#0000ff'],
      edge: '#ffffff',
      core: '',
      hotPalette: 'none'
    })
    expect(ends.first).toBe('#ff0000')
    expect(ends.last).toBe('#0000ff')
  })

  it('gradientEnds 对单色标也安全', () => {
    const ends = gradientEnds({
      palette: 'custom',
      stops: ['#123456'],
      edge: '#ffffff',
      core: '',
      hotPalette: 'none'
    })
    expect(ends.first).toBe('#123456')
    expect(ends.last).toBe('#123456')
  })

  it('色标数组不会被就地修改', () => {
    const stops = ['#ff0000', '#00ff00']
    const next = mergeSettings(DEFAULT_SETTINGS, { appearance: { gradient: { stops } } })
    next.appearance.gradient.stops.push('#0000ff')
    expect(stops).toHaveLength(2)
  })
})

describe('歌词设置', () => {
  it('默认启用，字号与位置有合理初值', () => {
    expect(DEFAULT_SETTINGS.lyrics.enabled).toBe(true)
    expect(DEFAULT_SETTINGS.lyrics.fontSize).toBe(22)
    expect(DEFAULT_SETTINGS.lyrics.offsetMs).toBe(0)
  })

  it('字号与位置被夹取到合法区间', () => {
    const big = parseSettings({ lyrics: { fontSize: 999, position: 5 } })
    expect(big.lyrics.fontSize).toBe(LIMITS.lyricFontSize.max)
    expect(big.lyrics.position).toBe(LIMITS.lyricPosition.max)
    const small = parseSettings({ lyrics: { fontSize: 1, position: -3 } })
    expect(small.lyrics.fontSize).toBe(LIMITS.lyricFontSize.min)
    expect(small.lyrics.position).toBe(LIMITS.lyricPosition.min)
  })

  it('时间轴微调支持负值并夹取', () => {
    expect(parseSettings({ lyrics: { offsetMs: -1200 } }).lyrics.offsetMs).toBe(-1200)
    expect(parseSettings({ lyrics: { offsetMs: 99999 } }).lyrics.offsetMs).toBe(LIMITS.lyricOffset.max)
  })

  it('非法值回落默认且不影响其他分组', () => {
    const parsed = parseSettings({ lyrics: { enabled: 'yes', fontSize: 'x' } })
    expect(parsed.lyrics).toEqual(DEFAULT_SETTINGS.lyrics)
    expect(parsed.appearance.shape).toBe(DEFAULT_SETTINGS.appearance.shape)
  })

  it('关闭歌词不影响外观设置', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, { lyrics: { enabled: false } })
    expect(next.lyrics.enabled).toBe(false)
    expect(next.appearance).toEqual(DEFAULT_SETTINGS.appearance)
  })
})

describe('窗口锁定', () => {
  it('默认锁定', () => {
    expect(DEFAULT_SETTINGS.system.locked).toBe(true)
  })

  it('可以解锁且不影响其他系统项', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, { system: { locked: false } })
    expect(next.system.locked).toBe(false)
    expect(next.system.alwaysOnTop).toBe(DEFAULT_SETTINGS.system.alwaysOnTop)
    expect(next.system.mousePassthrough).toBe(DEFAULT_SETTINGS.system.mousePassthrough)
  })

  it('非法值回落到默认（锁定）', () => {
    expect(parseSettings({ system: { locked: 'no' } }).system.locked).toBe(true)
  })
})

describe('mergeSettings', () => {
  it('只修改补丁里的字段', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, { appearance: { barWidth: 12 } })
    expect(next.appearance.barWidth).toBe(12)
    expect(next.appearance.barGap).toBe(DEFAULT_SETTINGS.appearance.barGap)
    expect(next.audio).toEqual(DEFAULT_SETTINGS.audio)
  })

  it('嵌套对象按字段合并', () => {
    const next = mergeSettings(DEFAULT_SETTINGS, {
      appearance: { gradient: { stops: ['#ffffff', '#000000'] } }
    })
    expect(next.appearance.gradient).toEqual({
      palette: DEFAULT_SETTINGS.appearance.gradient.palette,
      stops: ['#ffffff', '#000000'],
      edge: DEFAULT_SETTINGS.appearance.gradient.edge,
      core: DEFAULT_SETTINGS.appearance.gradient.core,
      hotPalette: DEFAULT_SETTINGS.appearance.gradient.hotPalette
    })
  })

  it('输入源可以显式置为 null', () => {
    const selected = mergeSettings(DEFAULT_SETTINGS, { audio: { inputSourceId: 'abc' } })
    expect(selected.audio.inputSourceId).toBe('abc')
    const cleared = mergeSettings(selected, { audio: { inputSourceId: null } })
    expect(cleared.audio.inputSourceId).toBeNull()
  })

  it('不修改原对象', () => {
    mergeSettings(DEFAULT_SETTINGS, { appearance: { barWidth: 30 }, system: { autoLaunch: false } })
    expect(DEFAULT_SETTINGS.appearance.barWidth).toBe(6)
    expect(DEFAULT_SETTINGS.system.autoLaunch).toBe(true)
  })

  it('空补丁得到等值的新对象', () => {
    expect(mergeSettings(DEFAULT_SETTINGS, {})).toEqual(DEFAULT_SETTINGS)
  })
})

describe('显示屏幕', () => {
  it('默认铺在主屏', () => {
    expect(DEFAULT_SETTINGS.system.displayId).toBeNull()
  })

  it('可以指定某块屏，也可以显式改回主屏', () => {
    const picked = mergeSettings(DEFAULT_SETTINGS, { system: { displayId: 2 } })
    expect(picked.system.displayId).toBe(2)
    const back = mergeSettings(picked, { system: { displayId: null } })
    expect(back.system.displayId).toBeNull()
  })

  it('落盘校验会丢掉非法的屏幕 id', () => {
    const parsed = parseSettings({ system: { displayId: 'abc' } })
    expect(parsed.system.displayId).toBeNull()
    expect(parseSettings({ system: { displayId: 1.5 } }).system.displayId).toBeNull()
    expect(parseSettings({ system: { displayId: 3 } }).system.displayId).toBe(3)
  })
})

describe('歌词颜色漂移', () => {
  it('默认开启一档，不需要用户先找到开关', () => {
    expect(DEFAULT_SETTINGS.lyrics.colorDrift).toBeGreaterThan(0)
  })

  it('可以调，也可以显式关掉', () => {
    const on = mergeSettings(DEFAULT_SETTINGS, { lyrics: { colorDrift: 0.8 } })
    expect(on.lyrics.colorDrift).toBe(0.8)
    const off = mergeSettings(on, { lyrics: { colorDrift: 0 } })
    expect(off.lyrics.colorDrift).toBe(0)
  })

  it('越界值被夹回 0..1', () => {
    expect(parseSettings({ lyrics: { colorDrift: 5 } }).lyrics.colorDrift).toBe(1)
    expect(parseSettings({ lyrics: { colorDrift: -2 } }).lyrics.colorDrift).toBe(0)
    expect(parseSettings({ lyrics: { colorDrift: 'x' } }).lyrics.colorDrift).toBe(
      DEFAULT_SETTINGS.lyrics.colorDrift
    )
  })
})
