import { z } from 'zod'
import { FFT_SIZES, FPS_LIMITS } from './constants'
import type { AppSettings, PresetEntry } from './settings'
import {
  BACKGROUND_MODES,
  BAR_STYLES,
  DEFAULT_SETTINGS,
  LAYOUT_MODES,
  LIMITS,
  PALETTE_IDS,
  PRESET_LIMITS,
  SPECTRUM_SHAPES,
  STAGE_BACKGROUNDS,
  STOP_LIMITS,
  THEME_IDS
} from './settings'

/**
 * 落盘校验：每个叶子都带 catch，字段非法时回落到默认值而不是整份丢弃；
 * 数值再做一次夹取，避免旧版本或被改坏的配置文件把界面带出范围。
 */
const num = (def: number, min: number, max: number) =>
  z
    .number()
    .catch(def)
    .transform(v => Math.min(max, Math.max(min, v)))

const hex = (def: string) =>
  z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .catch(def)
const bool = (def: boolean) => z.boolean().catch(def)

const d = DEFAULT_SETTINGS

const appearanceSchema = z
  .object({
    theme: z.enum(THEME_IDS).nullable().catch(null),
    shape: z.enum(SPECTRUM_SHAPES).catch(d.appearance.shape),
    shape2: z.union([z.enum(SPECTRUM_SHAPES), z.literal('none')]).catch(d.appearance.shape2),
    shape2Opacity: num(d.appearance.shape2Opacity, 0, 1),
    barStyle: z.enum(BAR_STYLES).catch(d.appearance.barStyle),
    layoutMode: z.enum(LAYOUT_MODES).catch(d.appearance.layoutMode),
    mirror: bool(d.appearance.mirror),
    edge: z
      .object({
        outline: bool(d.appearance.edge.outline),
        hollow: bool(d.appearance.edge.hollow)
      })
      .catch(d.appearance.edge),
    barWidth: num(d.appearance.barWidth, LIMITS.barWidth.min, LIMITS.barWidth.max),
    barGap: num(d.appearance.barGap, LIMITS.barGap.min, LIMITS.barGap.max),
    barRadius: num(d.appearance.barRadius, LIMITS.barRadius.min, LIMITS.barRadius.max),
    edgeFade: num(d.appearance.edgeFade, LIMITS.edgeFade.min, LIMITS.edgeFade.max),
    offsetX: num(d.appearance.offsetX, LIMITS.offsetPx.min, LIMITS.offsetPx.max),
    offsetY: num(d.appearance.offsetY, LIMITS.offsetPx.min, LIMITS.offsetPx.max),
    scale: num(d.appearance.scale, LIMITS.scale.min, LIMITS.scale.max),
    opacity: num(d.appearance.opacity, LIMITS.opacity.min, LIMITS.opacity.max),
    gradient: z
      .object({
        palette: z.enum(PALETTE_IDS).catch(d.appearance.gradient.palette),
        // 色标数组：逐项校验 HEX，数量夹到 2..8；
        // 整体非法（含少于 2 个合法色）时回落默认，避免画出空渐变
        stops: z
          .array(hex(d.appearance.gradient.stops[0]))
          .transform(arr => arr.slice(0, STOP_LIMITS.max))
          .refine(arr => arr.length >= STOP_LIMITS.min)
          .catch(d.appearance.gradient.stops),
        edge: hex(d.appearance.gradient.edge),
        core: z.string().catch(d.appearance.gradient.core),
        hotPalette: z.union([z.enum(PALETTE_IDS), z.literal('none')]).catch(d.appearance.gradient.hotPalette)
      })
      .catch(d.appearance.gradient),
    background: z
      .object({
        mode: z.enum(BACKGROUND_MODES).catch(d.appearance.background.mode),
        blur: num(d.appearance.background.blur, LIMITS.backgroundBlur.min, LIMITS.backgroundBlur.max),
        tint: hex(d.appearance.background.tint),
        tintOpacity: num(
          d.appearance.background.tintOpacity,
          LIMITS.backgroundOpacity.min,
          LIMITS.backgroundOpacity.max
        ),
        stage: z.enum(STAGE_BACKGROUNDS).catch(d.appearance.background.stage),
        stageOpacity: num(
          d.appearance.background.stageOpacity,
          LIMITS.backgroundOpacity.min,
          LIMITS.backgroundOpacity.max
        ),
        imageOpacity: num(1, 0, 1),
        stageFollowPalette: bool(d.appearance.background.stageFollowPalette),
        customImage: z.string().nullable().catch(null)
      })
      .catch(d.appearance.background),
    particles: z
      .object({
        enabled: bool(d.appearance.particles.enabled),
        intensity: num(
          d.appearance.particles.intensity,
          LIMITS.particleIntensity.min,
          LIMITS.particleIntensity.max
        ),
        size: num(1, 0.2, 3),
        speed: num(1, 0.2, 3),
        life: num(1, 0.2, 3),
        spread: num(1, 0, 3),
        gravity: num(1, -2, 3),
        lum: num(1, 0.2, 3)
      })
      .catch(d.appearance.particles),
    effects: z
      .object({
        bloom: bool(d.appearance.effects.bloom),
        peakHold: bool(d.appearance.effects.peakHold),
        spectrumColor: bool(d.appearance.effects.spectrumColor),
        aura: bool(d.appearance.effects.aura),
        energyFlow: bool(d.appearance.effects.energyFlow),
        waveform: bool(d.appearance.effects.waveform),
        depthBlur: bool(d.appearance.effects.depthBlur),
        intensity: num(
          d.appearance.effects.intensity,
          LIMITS.effectIntensity.min,
          LIMITS.effectIntensity.max
        ),
        adaptive: bool(d.appearance.effects.adaptive),
        ripple: bool(d.appearance.effects.ripple),
        verticalGradient: bool(d.appearance.effects.verticalGradient),
        bounce: bool(d.appearance.effects.bounce),
        glow: bool(d.appearance.effects.glow),
        // 细调统一 0..3。逐项过滤而不是整块 .catch：
        // 一个坏值不该把用户调好的其它项全清掉。
        tuning: z
          .record(z.string(), z.unknown())
          .transform(m => {
            const base = d.appearance.effects.tuning
            const out = { ...base }
            for (const key of Object.keys(base) as Array<keyof typeof base>) {
              const v = m[key]
              if (typeof v === 'number' && Number.isFinite(v)) {
                out[key] = Math.max(0, Math.min(3, v))
              }
            }
            return out
          })
          .catch(d.appearance.effects.tuning)
      })
      .catch(d.appearance.effects)
  })
  .catch(d.appearance)

/** 单条预设：外观整体复用 appearanceSchema，坏字段逐项回落而不是整条作废 */
const presetEntrySchema = z.object({
  id: z.string().catch(''),
  name: z.string().max(PRESET_LIMITS.nameMax).catch('未命名预设'),
  appearance: appearanceSchema
})

/**
 * 逐条校验预设列表：坏条目丢掉，好条目保留。
 *
 * 整块 .catch 会让用户存的几套预设因为一条脏数据一次性全丢，
 * 导入外部文件时尤其容易碰到半截数据。
 */
function sanitizePresetList(input: unknown): PresetEntry[] {
  if (!Array.isArray(input)) return []
  const out: PresetEntry[] = []
  for (const item of input) {
    if (out.length >= PRESET_LIMITS.listMax) break
    const parsed = presetEntrySchema.safeParse(item)
    if (!parsed.success) continue
    const data = parsed.data
    if (typeof data.id !== 'string' || data.id.length === 0) continue
    out.push({ id: data.id, name: data.name, appearance: data.appearance })
  }
  return out
}

const presetsSchema = z
  .object({
    list: z.unknown().transform(sanitizePresetList).catch([]),
    activeId: z.string().nullable().catch(null),
    custom: appearanceSchema.nullable().catch(null)
  })
  .catch(d.presets)

const audioSchema = z
  .object({
    minFreq: num(d.audio.minFreq, LIMITS.minFreq.min, LIMITS.minFreq.max),
    maxFreq: num(d.audio.maxFreq, LIMITS.maxFreq.min, LIMITS.maxFreq.max),
    gainDb: num(d.audio.gainDb, LIMITS.gainDb.min, LIMITS.gainDb.max),
    smoothing: num(d.audio.smoothing, LIMITS.smoothing.min, LIMITS.smoothing.max),
    fftSize: z
      .union([z.literal(512), z.literal(1024), z.literal(2048), z.literal(4096), z.literal(8192)])
      .catch(d.audio.fftSize),
    inputSourceId: z.string().nullable().catch(d.audio.inputSourceId)
  })
  .catch(d.audio)

/**
 * 窗口位置：非法或缺失一律当成"没有记忆"，由主进程回退到主屏居中。
 *
 * 这里刻意不用 num() 的逐字段 .catch —— 那会把 {x:'a'} 补成 x=0 变成"合法"位置，
 * 窗口就会莫名跳到屏幕左上角。位置是一个整体，坏一个字段就整块作废。
 */
const boundsNumber = (min: number, max: number) => z.number().transform(v => Math.min(max, Math.max(min, v)))

const windowBoundsSchema = z
  .object({
    x: boundsNumber(LIMITS.windowCoord.min, LIMITS.windowCoord.max),
    y: boundsNumber(LIMITS.windowCoord.min, LIMITS.windowCoord.max),
    width: boundsNumber(LIMITS.windowWidth.min, LIMITS.windowWidth.max),
    height: boundsNumber(LIMITS.windowHeight.min, LIMITS.windowHeight.max)
  })
  .nullable()
  .catch(d.system.windowBounds)

const systemSchema = z
  .object({
    fpsLimit: z.union([z.literal(30), z.literal(60), z.literal(0)]).catch(d.system.fpsLimit),
    autoLaunch: bool(d.system.autoLaunch),
    alwaysOnTop: bool(d.system.alwaysOnTop),
    mousePassthrough: bool(d.system.mousePassthrough),
    windowBounds: windowBoundsSchema,
    locked: bool(d.system.locked),
    autoDegrade: bool(d.system.autoDegrade),
    fillRatio: num(d.system.fillRatio, LIMITS.fillRatio.min, LIMITS.fillRatio.max),
    settingsOpacity: num(d.system.settingsOpacity, LIMITS.settingsOpacity.min, LIMITS.settingsOpacity.max),
    // 屏幕 id 是 Electron 给的整数；null 表示主屏
    displayId: z.number().int().nullable().catch(d.system.displayId)
  })
  .catch(d.system)

const lyricsSchema = z
  .object({
    enabled: bool(d.lyrics.enabled),
    fontSize: num(d.lyrics.fontSize, LIMITS.lyricFontSize.min, LIMITS.lyricFontSize.max),
    position: num(d.lyrics.position, LIMITS.lyricPosition.min, LIMITS.lyricPosition.max),
    offsetMs: num(d.lyrics.offsetMs, LIMITS.lyricOffset.min, LIMITS.lyricOffset.max),
    showTranslation: bool(d.lyrics.showTranslation),
    showTitle: bool(d.lyrics.showTitle),
    titleFontSize: num(d.lyrics.titleFontSize, LIMITS.titleFontSize.min, LIMITS.titleFontSize.max),
    titleGap: num(d.lyrics.titleGap, LIMITS.titleGap.min, LIMITS.titleGap.max),
    align: z.enum(['left', 'center', 'right']).catch(d.lyrics.align),
    color: hex(d.lyrics.color),
    glow: bool(d.lyrics.glow),
    glowColor: hex(d.lyrics.glowColor),
    multiLine: bool(d.lyrics.multiLine),
    contextLines: num(d.lyrics.contextLines, 1, 4).catch(d.lyrics.contextLines),
    lineGap: num(d.lyrics.lineGap, 0, 48),
    contextFade: num(d.lyrics.contextFade, 0, 1),
    karaoke: bool(d.lyrics.karaoke),
    karaokeColor: hex(d.lyrics.karaokeColor),
    fontWeight: num(d.lyrics.fontWeight, 300, 900),
    fontFamily: z.string().max(120).catch(d.lyrics.fontFamily),
    letterSpacing: num(d.lyrics.letterSpacing, -5, 30),
    activeScale: num(d.lyrics.activeScale, 0.8, 1.6),
    contextScale: num(d.lyrics.contextScale, 0.6, 1),
    glowBlur: num(d.lyrics.glowBlur, 0, 60),
    strokeWidth: num(d.lyrics.strokeWidth, 0, 8),
    strokeColor: hex(d.lyrics.strokeColor),
    fadeInMs: num(d.lyrics.fadeInMs, 0, 2000),
    dissolve: bool(d.lyrics.dissolve),
    plateColor: hex(d.lyrics.plateColor),
    plateRadius: num(d.lyrics.plateRadius, 0, 40),
    breathe: num(d.lyrics.breathe, 0, 0.2),
    colorDrift: num(d.lyrics.colorDrift, LIMITS.lyricColorDrift.min, LIMITS.lyricColorDrift.max),
    online: bool(d.lyrics.online),
    kugouSync: bool(d.lyrics.kugouSync),
    shadow: num(d.lyrics.shadow, 0, 100),
    plate: num(d.lyrics.plate, 0, 100),
    overrides: z.record(z.string(), z.string()).catch({}),
    // 先收 unknown 再逐项过滤：用 z.number() 时只要混进一个坏值，
    // 整张表就会被 .catch() 回落为空 —— 用户辛苦调的单曲偏移全丢。
    offsetOverrides: z
      .record(z.string(), z.unknown())
      .transform(m => {
        const out: Record<string, number> = {}
        for (const [k, v] of Object.entries(m)) {
          if (typeof v === 'number' && Number.isFinite(v)) out[k] = v
        }
        return out
      })
      .catch({}),
    // 目录数组：容忍脏数据。
    // 原来写 z.array(z.string()).catch(默认空数组)，只要有一个非法项，
    // 整组目录会被回落成空 —— 用户的歌词目录就这么无声消失了。
    // 现在改为逐项过滤：坏项丢掉，好项保留。
    searchDirs: z
      .array(z.unknown())
      .transform(arr => arr.filter((d): d is string => typeof d === 'string' && d.length > 0))
      .catch([])
  })
  .catch(d.lyrics)

const settingsSchema = z
  .object({
    version: z.literal(1).catch(1),
    appearance: appearanceSchema,
    audio: audioSchema,
    system: systemSchema,
    lyrics: lyricsSchema,
    presets: presetsSchema
  })
  .catch(DEFAULT_SETTINGS)

/**
 * 不校验预设的版本：预设列表是整份设置里最贵的部分
 * （每条预设都要完整跑一遍外观 schema，最多 24 条 + 一份 custom），
 * 而拖滑块产生的 patch 几乎不会碰它。
 */
const settingsLiteSchema = z
  .object({
    version: z.literal(1).catch(1),
    appearance: appearanceSchema,
    audio: audioSchema,
    system: systemSchema,
    lyrics: lyricsSchema,
    presets: z.unknown()
  })
  .catch(DEFAULT_SETTINGS)

/**
 * 解析导入的预设文件。
 *
 * 接受两种形状：{ presets: [...] } 或直接就是一个数组。
 * 不合法的部分逐项过滤，最坏情况返回空数组而不是抛错 ——
 * 导入失败时界面只要提示「没读到预设」即可。
 */
export function parsePresetFile(raw: unknown): PresetEntry[] {
  if (Array.isArray(raw)) return sanitizePresetList(raw)
  if (typeof raw === 'object' && raw !== null) {
    return sanitizePresetList((raw as { presets?: unknown }).presets)
  }
  return []
}

/**
 * 把任意输入收敛成一份合法设置；返回类型标注同时保证 schema 与 AppSettings 一致。
 *
 * `presets` 传入时直接沿用这一份，不再重跑预设校验（调用方手里那份已经是校验过的）。
 */
export function parseSettings(raw: unknown, presets?: AppSettings['presets']): AppSettings {
  if (presets) {
    const { presets: _ignored, ...rest } = settingsLiteSchema.parse(raw)
    return { ...rest, presets }
  }
  return settingsSchema.parse(raw)
}

/** 供测试与调试使用 */
export const KNOWN_KEYS = { FFT_SIZES, FPS_LIMITS }
