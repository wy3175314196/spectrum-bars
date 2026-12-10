import { useCallback, useEffect, useRef, useState } from 'react'
import { FFT_SIZES } from '../../shared/constants'
import type { DisplayInfo } from '../../shared/ipc'
import { QUALITY_LABELS } from '../../shared/quality'
import type {
  AppSettings,
  BarStyle,
  FftSize,
  FpsLimit,
  LayoutMode,
  OverlayShape,
  SettingsPatch,
  SpectrumShape
} from '../../shared/settings'
import {
  BAR_STYLE_LABELS,
  BAR_STYLES,
  DEFAULT_SETTINGS,
  LAYOUT_MODE_LABELS,
  LAYOUT_MODES,
  LIMITS,
  PALETTES,
  SHAPE_LABELS,
  SPECTRUM_SHAPES
} from '../../shared/settings'
import { effectApplicability, effectInapplicableReason } from '../../shared/shapeCapability'
import type { EngineStatus } from '../../shared/status'
import { themeAppearance } from '../../shared/themes'
import type { SelectOption } from './controls/Fields'
import { ColorField, SelectField, SwitchField } from './controls/Fields'
import { LogSlider, Slider } from './controls/Slider'
import { GradientEditor } from './GradientEditor'
export interface SectionProps {
  settings: AppSettings
  onPatch: (patch: SettingsPatch) => void
}

const DEFAULT_SOURCE = '__default__'

const SHAPE_HINTS: Record<SpectrumShape, string> = {
  bars: '经典对称柱状，上下镜像',
  stereo: '等轴测立体柱，带顶面与侧面，有厚度感',
  dots: '柱顶化作上下两枚光点',
  line: '把柱顶连成平滑声波曲线',
  blocks: '方形格子逐级堆叠，数字均衡器质感',
  radial: '绕中心辐射成一圈，低频在正下方',
  spiral: '从中心盘绕数圈，像一条能量臂',
  ridge: '把频段高点连成一条对称山形轮廓，可选实心剪影或只描边',
  fork: '每根柱顶端分成两个叉角，音量越大张开越开',
  cloud: '每个频段散成一团点阵，能量越高点越多越大',
  beads: '每个频段是一颗珠子，能量越高珠子越大，珠子间有细线相连',
  spokes: '每根频谱变成一条从中心向外辐射的直条，绕满一圈——彻底摆脱长条排布',
  area: '把柱顶连成平滑曲线并向下填充成一整片发光的面，适合叠在别的形态下面',
  arcs: '把频段分成若干组画成同心圆弧，半径随能量涨落，像水面涟漪',
  tiles: '每根柱是一列方格，逐格点亮并留出暗格，像 LED 电平表',
  ripples: '每个频段以基线上的点为圆心画几圈同心圆，像各自激起的水波'
}

const FFT_LABELS: Record<FftSize, string> = {
  512: '512（响应最快）',
  1024: '1024',
  2048: '2048（推荐）',
  4096: '4096',
  8192: '8192（低频最细）'
}

export function AppearanceSection({ settings, onPatch }: SectionProps) {
  const a = settings.appearance

  /**
   * 切换形态：**只换形态，不动任何参数**。
   *
   * 早先会顺带套用该形态的推荐特效与粒子配置。问题在于：
   * 用户精心调好的一套参数，换个形态就被悄悄覆盖了，
   * 而且覆盖后自己也说不清哪几项被改过。
   *
   * 现在形态与参数完全解耦：选什么形态就用当前参数渲染。
   * 想恢复标准值，各分区标题旁都有「重置」。
   */
  const applyShape = (shape: SpectrumShape): void => {
    onPatch({ appearance: { shape } })
  }

  /** 该特效在当前形态下是否成立 */

  const applicable = (effect: string): boolean => effectApplicability(a.shape)[effect] !== false

  /** 不成立时把说明换成原因，用户才知道为什么点不动 */
  const applyReason = (effect: string, shape: SpectrumShape, normal: string): string =>
    applicable(effect) ? normal : `不适用：${effectInapplicableReason(effect, shape)}`

  return (
    <section className="section">
      <SectionHead
        title="外观"
        onReset={() =>
          onPatch({
            appearance: {
              // 套了主题就回到该主题的外观，否则回到出厂默认
              ...(themeAppearance(a.theme) ?? DEFAULT_SETTINGS.appearance),
              theme: a.theme
            }
          })
        }
      />
      <Slider
        label="整体透明度"
        value={a.opacity}
        min={LIMITS.opacity.min}
        max={LIMITS.opacity.max}
        step={0.05}
        display={`${Math.round(a.opacity * 100)}%`}
        defaultValue={DEFAULT_SETTINGS.appearance.opacity}
        onChange={v => onPatch({ appearance: { opacity: v } })}
      />
      <Slider
        label="频谱大小"
        value={a.scale}
        min={LIMITS.scale.min}
        max={LIMITS.scale.max}
        step={0.01}
        display={`${Math.round(a.scale * 100)}%`}
        defaultValue={DEFAULT_SETTINGS.appearance.scale}
        onChange={v => onPatch({ appearance: { scale: v } })}
      />
      <Slider
        label="水平偏移"
        value={a.offsetX}
        min={LIMITS.offsetPx.min}
        max={LIMITS.offsetPx.max}
        step={5}
        display={`${a.offsetX > 0 ? '+' : ''}${a.offsetX} px`}
        defaultValue={DEFAULT_SETTINGS.appearance.offsetX}
        onChange={v => onPatch({ appearance: { offsetX: v } })}
      />
      <Slider
        label="垂直偏移"
        value={a.offsetY}
        min={LIMITS.offsetPx.min}
        max={LIMITS.offsetPx.max}
        step={5}
        display={`${a.offsetY > 0 ? '+' : ''}${a.offsetY} px`}
        defaultValue={DEFAULT_SETTINGS.appearance.offsetY}
        onChange={v => onPatch({ appearance: { offsetY: v } })}
      />
      <Slider
        label="柱体宽度"
        value={a.barWidth}
        min={LIMITS.barWidth.min}
        max={LIMITS.barWidth.max}
        step={1}
        display={`${a.barWidth} px`}
        defaultValue={DEFAULT_SETTINGS.appearance.barWidth}
        onChange={v => onPatch({ appearance: { barWidth: v } })}
      />
      <Slider
        label="柱体间距"
        value={a.barGap}
        min={LIMITS.barGap.min}
        max={LIMITS.barGap.max}
        step={1}
        display={`${a.barGap} px`}
        defaultValue={DEFAULT_SETTINGS.appearance.barGap}
        onChange={v => onPatch({ appearance: { barGap: v } })}
      />
      <Slider
        label="圆角半径"
        value={a.barRadius}
        min={LIMITS.barRadius.min}
        max={LIMITS.barRadius.max}
        step={0.5}
        display={`${a.barRadius} px`}
        defaultValue={DEFAULT_SETTINGS.appearance.barRadius}
        onChange={v => onPatch({ appearance: { barRadius: v } })}
      />
      <Slider
        label="边缘渐隐范围"
        value={a.edgeFade}
        min={LIMITS.edgeFade.min}
        max={LIMITS.edgeFade.max}
        step={0.01}
        display={`${Math.round(a.edgeFade * 100)}%`}
        defaultValue={DEFAULT_SETTINGS.appearance.edgeFade}
        onChange={v => onPatch({ appearance: { edgeFade: v } })}
      />
      <div className="section__sub">形态</div>
      <SelectField
        label="频谱形态"
        value={a.shape}
        options={SPECTRUM_SHAPES.map(s => ({ value: s, label: SHAPE_LABELS[s] }))}
        hint={SHAPE_HINTS[a.shape]}
        onChange={v => applyShape(v as SpectrumShape)}
      />
      <SelectField
        label="叠加形态"
        value={a.shape2}
        options={[
          { value: 'none', label: '不叠加' },
          ...SPECTRUM_SHAPES.map(s => ({ value: s, label: SHAPE_LABELS[s] }))
        ]}
        hint="与主形态同时绘制，两层叠在一起（比如「对称柱 + 声波面」= 柱子从一片光里长出来）"
        onChange={v => onPatch({ appearance: { shape2: v as OverlayShape } })}
      />
      <Slider
        label="叠加层透明度"
        value={a.shape2Opacity}
        min={0}
        max={1}
        step={0.05}
        disabled={a.shape2 === 'none'}
        display={a.shape2 === 'none' ? '未叠加' : `${Math.round(a.shape2Opacity * 100)}%`}
        onChange={v => onPatch({ appearance: { shape2Opacity: v } })}
      />
      <SelectField
        label="柱体轮廓"
        value={a.barStyle}
        options={BAR_STYLES.map(s => ({ value: s, label: BAR_STYLE_LABELS[s] }))}
        hint={applyReason('verticalGradient', a.shape, '只改柱子的外形轮廓，配色、发光、粒子都不变')}
        onChange={v => onPatch({ appearance: { barStyle: v as BarStyle } })}
      />
      <SelectField
        label="整体排布"
        value={a.layoutMode}
        options={LAYOUT_MODES.map(m => ({ value: m, label: LAYOUT_MODE_LABELS[m] }))}
        hint="贴底生长适合当作桌面底部的状态条"
        onChange={v => onPatch({ appearance: { layoutMode: v as LayoutMode } })}
      />
      <SwitchField
        label="上下对称"
        hint="关闭后只画上半部分，画面更省空间（贴底布局下自动只画上半）"
        checked={a.mirror}
        onChange={v => onPatch({ appearance: { mirror: v } })}
      />
      <div className="section__sub">边缘修饰</div>
      <SwitchField
        label="轮廓描边"
        hint="在图形边缘再描一圈亮边，强化外形"
        checked={a.edge.outline}
        onChange={v => onPatch({ appearance: { edge: { outline: v } } })}
      />
      <SwitchField
        label="镂空模式"
        hint="只画外框、内部空心，适合极简风格"
        checked={a.edge.hollow}
        onChange={v => onPatch({ appearance: { edge: { hollow: v } } })}
      />
      <div className="section__sub">配色</div>
      <div className="palette-grid">
        {PALETTES.map(p => (
          <button
            key={p.id}
            type="button"
            className={`palette-swatch${a.gradient.palette === p.id ? ' is-active' : ''}`}
            title={p.name}
            aria-pressed={a.gradient.palette === p.id}
            style={{ background: `linear-gradient(90deg, ${p.stops.join(', ')})` }}
            onClick={() =>
              onPatch({
                appearance: { gradient: { palette: p.id, stops: [...p.stops], edge: p.edge } }
              })
            }
          >
            <span>{p.name}</span>
          </button>
        ))}
      </div>
      {/* 色标：可视化渐变编辑器 */}
      <GradientEditor
        stops={a.gradient.stops}
        palette={a.gradient.palette}
        onChange={next => onPatch({ appearance: { gradient: next } })}
      />
      <ColorField
        label="边缘色"
        value={a.gradient.edge}
        onChange={v => onPatch({ appearance: { gradient: { edge: v } } })}
      />
      <SelectField
        label="高能配色"
        value={a.gradient.hotPalette}
        options={[
          { value: 'none', label: '不随情绪变色' },
          ...PALETTES.map(p => ({ value: p.id, label: p.name }))
        ]}
        hint="情绪（鼓点密度与响度）升高时，配色向这一套平滑过渡"
        onChange={v =>
          onPatch({ appearance: { gradient: { hotPalette: v as (typeof PALETTES)[number]['id'] | 'none' } } })
        }
      />
      <div className="section__sub">背景</div>
      <SwitchField
        label="频谱粒子"
        hint="柱子顶端溅出光点，越高越密"
        checked={a.particles.enabled}
        onChange={v => onPatch({ appearance: { particles: { enabled: v } } })}
      />
      <Slider
        label="粒子强度"
        value={a.particles.intensity}
        min={LIMITS.particleIntensity.min}
        max={LIMITS.particleIntensity.max}
        step={0.01}
        disabled={!a.particles.enabled}
        display={a.particles.enabled ? `${Math.round(a.particles.intensity * 100)}%` : '已关闭'}
        onChange={v => onPatch({ appearance: { particles: { intensity: v } } })}
      />
      <div className="section__sub">粒子形态</div>
      <Slider
        label="粒子大小"
        value={a.particles.size}
        min={0.2}
        max={3}
        step={0.05}
        disabled={!a.particles.enabled}
        display={`${Math.round(a.particles.size * 100)}%`}
        onChange={v => onPatch({ appearance: { particles: { size: v } } })}
      />
      <Slider
        label="喷射速度"
        value={a.particles.speed}
        min={0.2}
        max={3}
        step={0.05}
        disabled={!a.particles.enabled}
        display={`${Math.round(a.particles.speed * 100)}%`}
        onChange={v => onPatch({ appearance: { particles: { speed: v } } })}
      />
      <Slider
        label="存活时长"
        value={a.particles.life}
        min={0.2}
        max={3}
        step={0.05}
        disabled={!a.particles.enabled}
        display={`${Math.round(a.particles.life * 100)}%`}
        onChange={v => onPatch({ appearance: { particles: { life: v } } })}
      />
      <Slider
        label="扩散范围"
        value={a.particles.spread}
        min={0}
        max={3}
        step={0.05}
        disabled={!a.particles.enabled}
        display={a.particles.spread === 0 ? '笔直' : `${Math.round(a.particles.spread * 100)}%`}
        onChange={v => onPatch({ appearance: { particles: { spread: v } } })}
      />
      <Slider
        label="重力"
        value={a.particles.gravity}
        min={-2}
        max={3}
        step={0.05}
        disabled={!a.particles.enabled}
        display={
          a.particles.gravity < 0
            ? `向上 ${Math.abs(Math.round(a.particles.gravity * 100))}%`
            : `${Math.round(a.particles.gravity * 100)}%`
        }
        onChange={v => onPatch({ appearance: { particles: { gravity: v } } })}
      />
      <Slider
        label="粒子亮度"
        value={a.particles.lum}
        min={0.2}
        max={3}
        step={0.05}
        disabled={!a.particles.enabled}
        display={`${Math.round(a.particles.lum * 100)}%`}
        onChange={v => onPatch({ appearance: { particles: { lum: v } } })}
      />
    </section>
  )
}

export function AudioSection({ settings, onPatch, status }: SectionProps & { status: EngineStatus }) {
  const a = settings.audio
  const defaultSource = status.sources.find(source => source.isDefault)
  const sourceOptions: SelectOption<string>[] = [
    {
      value: DEFAULT_SOURCE,
      label: defaultSource ? `跟随系统默认输出（${defaultSource.label}）` : '跟随系统默认输出'
    },
    ...status.sources
      .filter(source => !source.isDefault)
      .map(source => ({ value: source.id, label: source.label, disabled: !status.selectable }))
  ]
  const sourceHint =
    status.providerId === 'mock'
      ? '当前为模拟信号模式，不捕获系统音频'
      : status.providerId === 'native'
        ? '原生 WASAPI loopback，可指定具体输出设备'
        : '内置 loopback 只能跟随系统默认输出，其他设备仅供查看'

  return (
    <section className="section">
      <SectionHead title="音频" onReset={() => onPatch({ audio: { ...DEFAULT_SETTINGS.audio } })} />
      <LogSlider
        label="低切频率（高通）"
        value={a.minFreq}
        min={LIMITS.minFreq.min}
        max={LIMITS.minFreq.max}
        onChange={v => onPatch({ audio: { minFreq: v } })}
      />
      <LogSlider
        label="高切频率（低通）"
        value={a.maxFreq}
        min={LIMITS.maxFreq.min}
        max={LIMITS.maxFreq.max}
        onChange={v => onPatch({ audio: { maxFreq: v } })}
      />
      <Slider
        label="灵敏度增益"
        value={a.gainDb}
        min={LIMITS.gainDb.min}
        max={LIMITS.gainDb.max}
        step={0.5}
        display={`${a.gainDb > 0 ? '+' : ''}${a.gainDb.toFixed(1)} dB`}
        onChange={v => onPatch({ audio: { gainDb: v } })}
      />
      <Slider
        label="平滑度"
        value={a.smoothing}
        min={LIMITS.smoothing.min}
        max={LIMITS.smoothing.max}
        step={0.01}
        display={`${Math.round(a.smoothing * 100)}%`}
        onChange={v => onPatch({ audio: { smoothing: v } })}
      />
      <SelectField
        label="FFT 采样大小"
        value={String(a.fftSize)}
        options={FFT_SIZES.map(size => ({ value: String(size), label: FFT_LABELS[size] }))}
        onChange={v => onPatch({ audio: { fftSize: Number(v) as FftSize } })}
      />
      <SelectField
        label="音频输入源"
        value={a.inputSourceId ?? DEFAULT_SOURCE}
        options={sourceOptions}
        hint={sourceHint}
        onChange={v => onPatch({ audio: { inputSourceId: v === DEFAULT_SOURCE ? null : v } })}
      />
    </section>
  )
}

/**
 * 频谱窗口铺在哪块屏上。
 *
 * 屏幕列表要向主进程要（渲染进程拿不到 Electron 的 screen 模块），
 * 所以单独一个组件：只在挂载时拉一次，之后靠设置值驱动。
 */
function DisplayField({
  value,
  onChange
}: {
  value: number | null
  onChange: (id: number | null) => void
}): React.ReactElement {
  const [displays, setDisplays] = useState<DisplayInfo[]>([])
  useEffect(() => {
    let alive = true
    void window.spectrum.system
      .displays()
      .then(list => {
        if (alive) setDisplays(list)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const options: SelectOption<string>[] = [
    { value: PRIMARY_DISPLAY, label: '主屏（跟随系统）' },
    ...displays
      .filter(display => !display.isPrimary)
      .map(display => ({ value: String(display.id), label: display.label }))
  ]
  // 选中的屏已经拔掉时显示回退到主屏
  const current =
    value !== null && displays.some(display => display.id === value) ? String(value) : PRIMARY_DISPLAY

  return (
    <SelectField
      label="显示屏幕"
      value={current}
      options={options}
      hint="只有一块屏时不用管；选中的屏拔掉后自动回退主屏"
      onChange={v => onChange(v === PRIMARY_DISPLAY ? null : Number(v))}
    />
  )
}

const PRIMARY_DISPLAY = 'primary'

export function SystemSection({ settings, onPatch, status }: SectionProps & { status: EngineStatus }) {
  return (
    <section className="section">
      <SectionHead title="系统与性能" onReset={() => onPatch({ system: { ...DEFAULT_SETTINGS.system } })} />
      <SelectField
        label="帧率限制"
        value={String(settings.system.fpsLimit)}
        options={[
          { value: '30', label: '30 FPS' },
          { value: '60', label: '60 FPS' },
          { value: '0', label: '无限制（跟随显示器刷新率）' }
        ]}
        onChange={v => onPatch({ system: { fpsLimit: Number(v) as FpsLimit } })}
      />
      <AutoLaunchField />
      <SwitchField
        label="锁定窗口"
        hint="常驻桌面，无法隐藏、最小化或关闭；需在托盘菜单解锁"
        checked={settings.system.locked}
        onChange={v => onPatch({ system: { locked: v } })}
      />
      <div className="section__sub">窗口</div>
      <DisplayField
        value={settings.system.displayId}
        onChange={id => onPatch({ system: { displayId: id } })}
      />
      <Slider
        label="占屏比例"
        value={settings.system.fillRatio}
        min={LIMITS.fillRatio.min}
        max={LIMITS.fillRatio.max}
        step={0.05}
        display={`${Math.round(settings.system.fillRatio * 100)}%`}
        onChange={v => onPatch({ system: { fillRatio: v } })}
      />
      <span className="field__hint">
        只缩放频谱内容：窗口、背景与歌词始终铺满屏幕，缩小后四周不会露出桌面
      </span>
      <div className="section__sub">设置窗口</div>
      <Slider
        label="本窗口透明度"
        value={settings.system.settingsOpacity}
        min={LIMITS.settingsOpacity.min}
        max={LIMITS.settingsOpacity.max}
        step={0.01}
        display={`${Math.round(settings.system.settingsOpacity * 100)}%`}
        onChange={v => onPatch({ system: { settingsOpacity: v } })}
      />
      <SwitchField
        label="掉帧时自动降画质"
        hint="连续掉帧会减少粒子、关闭辉光等昂贵特效；关闭后保持完整画质"
        checked={settings.system.autoDegrade}
        onChange={v => onPatch({ system: { autoDegrade: v } })}
      />
      <div className="field field--row">
        <span className="field__label">实测帧率</span>
        <span className="field__value">
          {status.fps} FPS · p95 {status.frameTimeP95}ms
          {status.degraded ? `（${QUALITY_LABELS[status.quality as 0 | 1 | 2] ?? '精简'}）` : ''}
        </span>
      </div>
      <div className="field field--row">
        <span className="field__label">当前柱数</span>
        <span className="field__value">{status.barCount}</span>
      </div>
      <div className="field field--row">
        <span className="field__label">PCM 积压</span>
        <span className="field__value">{status.pcmBacklog} 样本</span>
      </div>
      <div className="section__sub">诊断</div>
      <div className="lyric-actions">
        <button
          type="button"
          className="toast__action"
          title="日志会记录启动、窗口、采集与歌词的关键事件，出问题时把这里面的文件发来即可"
          onClick={() => void window.spectrum.logs.openFolder()}
        >
          打开日志目录
        </button>
        <button
          type="button"
          className="toast__action"
          onClick={() => {
            void window.spectrum.update.check().then(r => {
              if (!r.latest) {
                alert('当前已是最新版本')
                return
              }
              if (r.url && confirm(`发现新版本 ${r.latest}，是否打开下载页？`)) {
                window.open(r.url, '_blank')
              }
            })
          }}
        >
          检查更新
        </button>
      </div>
    </section>
  )
}

/** 歌词字体候选；值直接写进 CSS font-family */
const FONT_OPTIONS: { value: string; label: string }[] = [
  { value: 'default', label: '默认（雅黑 / 苹方）' },
  { value: '"Microsoft YaHei", sans-serif', label: '微软雅黑' },
  { value: 'SimHei, sans-serif', label: '黑体' },
  { value: 'SimSun, serif', label: '宋体' },
  { value: 'KaiTi, serif', label: '楷体' },
  { value: 'Consolas, monospace', label: '等宽 Consolas' },
  { value: 'Georgia, serif', label: 'Georgia 衬线' }
]

export function LyricsSection({ settings, onPatch }: SectionProps) {
  const l = settings.lyrics
  // 当前歌曲的匹配情况：标题、已匹配文件、候选列表
  const [match, setMatch] = useState<{
    title: string
    artist: string
    current: string | null
    pinned: boolean
    line: string | null
    smtc?: 'ok' | 'unavailable'
    candidates: { path: string; name: string; score: number }[]
  } | null>(null)

  const refreshMatch = useCallback(() => {
    void window.spectrum.lyrics.candidates().then(setMatch)
  }, [])

  useEffect(() => {
    refreshMatch()
    // 每 2 秒刷新一次：换歌时能自动更新候选，不用手动点
    const t = setInterval(refreshMatch, 2000)
    return () => clearInterval(t)
  }, [refreshMatch])
  return (
    <section className="section">
      <SectionHead title="歌词" onReset={() => onPatch({ lyrics: { ...DEFAULT_SETTINGS.lyrics } })} />
      <div className="section__sub">当前歌曲</div>
      <div className="field field--row">
        <span className="field__label">
          {match?.title
            ? match.artist
              ? `${match.title} — ${match.artist}`
              : match.title
            : match?.smtc === 'unavailable'
              ? '系统媒体服务无响应'
              : '未检测到播放中的歌曲'}
        </span>
        <span className="field__value">
          {!match?.title ? '' : match.pinned ? '手动指定' : match.current ? '自动匹配' : '未匹配'}
        </span>
      </div>
      {match?.current && (
        <div className="field field--row">
          <span className="field__label">当前歌词</span>
          <span className="field__value">{match.line ?? '（这一句还没到）'}</span>
        </div>
      )}

      {/* 匹配到的文件，以及两个操作：换一个 / 取消手动指定 */}
      <div className="field field--row">
        <span className="field__label">匹配文件</span>
        <span className="field__value" title={match?.current ?? ''}>
          {match?.current ? match.current.split(/[\\/]/).pop() : '无'}
        </span>
      </div>
      <div className="lyric-actions">
        <button
          type="button"
          className="toast__action"
          disabled={!match?.title}
          title={
            match?.title
              ? '为当前这首歌指定一个 .lrc，换歌会自动换回来'
              : '先让播放器开始播放，识别到歌名后才能指定'
          }
          onClick={() => {
            void window.spectrum.lyrics.pickFile().then(picked => {
              if (!picked) return
              refreshMatch()
            })
          }}
        >
          更换歌词文件…
        </button>
        {match?.pinned && (
          <button
            type="button"
            className="toast__action"
            onClick={() => {
              void window.spectrum.lyrics.unpin().then(refreshMatch)
            }}
          >
            取消手动指定
          </button>
        )}
        <button
          type="button"
          className="toast__action"
          onClick={() => {
            void window.spectrum.lyrics.refresh().then(refreshMatch)
          }}
        >
          重新匹配
        </button>
      </div>

      {match?.smtc === 'unavailable' && (
        <div className="hint-block">
          系统媒体服务未响应。先让播放器真正开始播放；若仍无反应，重启播放器或电脑可恢复。
          也可以点「更换歌词文件…」手动指定，歌词仍会随声音滚动。
        </div>
      )}
      {match && !match.current && match.title && (
        <div className="hint-block">
          没找到对应歌词：把 .lrc 放进歌词目录（「歌手 - 歌名.lrc」或「歌名.lrc」）， 或在下方候选里点一个。
        </div>
      )}

      {match && match.candidates.length > 0 && (
        <>
          <div className="section__sub">其他候选（点一下改用）</div>
          <div className="candidate-list">
            {match.candidates.slice(0, 8).map(c => (
              <button
                key={c.path}
                type="button"
                className={`candidate-item${match.current === c.path ? ' is-active' : ''}`}
                title={c.path}
                onClick={() => {
                  void window.spectrum.lyrics.pin(c.path).then(refreshMatch)
                }}
              >
                <span className="candidate-item__name">{c.name}</span>
                <span className="candidate-item__score">{c.score}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <SwitchField
        label="显示歌词"
        hint="读取系统正在播放的曲目，按 LRC 时间轴同步高亮"
        checked={l.enabled}
        onChange={v => onPatch({ lyrics: { enabled: v } })}
      />
      <SwitchField
        label="在线获取歌词"
        hint="本地找不到时，按「歌手 - 歌名」向酷狗歌词接口查一次并下载到本地歌词目录；会把歌名与歌手发给该服务"
        checked={l.online}
        onChange={v => onPatch({ lyrics: { online: v } })}
      />
      <SwitchField
        label="实时同步酷狗歌词"
        hint="盯着酷狗客户端的本地歌词缓存：有新歌词就解密并导入程序的歌词目录，当前播放的歌立刻显示；只读本机文件，不联网"
        checked={l.kugouSync}
        onChange={v => onPatch({ lyrics: { kugouSync: v } })}
      />
      <Slider
        label="字号"
        value={l.fontSize}
        min={LIMITS.lyricFontSize.min}
        max={LIMITS.lyricFontSize.max}
        step={1}
        disabled={!l.enabled}
        display={`${l.fontSize} px`}
        onChange={v => onPatch({ lyrics: { fontSize: v } })}
      />
      <Slider
        label="垂直位置"
        value={l.position}
        min={LIMITS.lyricPosition.min}
        max={LIMITS.lyricPosition.max}
        step={0.01}
        disabled={!l.enabled}
        display={`${Math.round(l.position * 100)}%`}
        onChange={v => onPatch({ lyrics: { position: v } })}
      />
      <Slider
        label="时间轴微调"
        value={l.offsetMs}
        min={LIMITS.lyricOffset.min}
        max={LIMITS.lyricOffset.max}
        step={50}
        disabled={!l.enabled}
        display={`${l.offsetMs > 0 ? '+' : ''}${l.offsetMs} ms`}
        onChange={v => onPatch({ lyrics: { offsetMs: v } })}
      />

      <div className="section__sub">显示方式</div>
      <SwitchField
        label="多行显示"
        hint="同时显示上下文，更容易跟着唱"
        checked={l.multiLine}
        onChange={v => onPatch({ lyrics: { multiLine: v } })}
      />
      <Slider
        label="上下文行数"
        value={l.contextLines}
        min={1}
        max={4}
        step={1}
        disabled={!l.enabled || !l.multiLine}
        display={`${l.contextLines} 行`}
        onChange={v => onPatch({ lyrics: { contextLines: v } })}
      />
      <Slider
        label="上下文柔和度"
        value={Math.round(l.contextFade * 100)}
        min={0}
        max={100}
        step={1}
        disabled={!l.enabled || !l.multiLine}
        display={`${Math.round(l.contextFade * 100)}%`}
        onChange={v => onPatch({ lyrics: { contextFade: v / 100 } })}
      />
      <Slider
        label="行间距"
        value={l.lineGap}
        min={0}
        max={48}
        step={1}
        disabled={!l.enabled}
        display={`${l.lineGap} px`}
        onChange={v => onPatch({ lyrics: { lineGap: v } })}
      />
      <SwitchField
        label="逐字高亮"
        hint="按本行时长在字间推进，跟得上节奏"
        checked={l.karaoke}
        onChange={v => onPatch({ lyrics: { karaoke: v } })}
      />
      <ColorField
        label="已唱部分颜色"
        value={l.karaokeColor}
        onChange={v => onPatch({ lyrics: { karaokeColor: v } })}
      />

      <div className="section__sub">文字样式</div>
      <Slider
        label="字重"
        value={l.fontWeight}
        min={300}
        max={900}
        step={100}
        disabled={!l.enabled}
        display={`${l.fontWeight}`}
        onChange={v => onPatch({ lyrics: { fontWeight: v } })}
      />
      <Slider
        label="阴影强度"
        value={l.shadow}
        min={0}
        max={100}
        step={1}
        disabled={!l.enabled}
        display={`${l.shadow}%`}
        onChange={v => onPatch({ lyrics: { shadow: v } })}
      />
      <Slider
        label="文字底衬"
        value={l.plate}
        min={0}
        max={100}
        step={1}
        disabled={!l.enabled}
        display={l.plate === 0 ? '关闭' : `${l.plate}%`}
        onChange={v => onPatch({ lyrics: { plate: v } })}
      />
      <ColorField
        label="底衬颜色"
        value={l.plateColor}
        onChange={v => onPatch({ lyrics: { plateColor: v } })}
      />
      <Slider
        label="底衬圆角"
        value={l.plateRadius}
        min={0}
        max={40}
        step={1}
        disabled={!l.enabled || l.plate === 0}
        display={`${l.plateRadius} px`}
        onChange={v => onPatch({ lyrics: { plateRadius: v } })}
      />

      <div className="section__sub">字体</div>
      <SelectField
        label="字体"
        value={l.fontFamily || 'default'}
        options={FONT_OPTIONS}
        onChange={v => onPatch({ lyrics: { fontFamily: v === 'default' ? '' : v } })}
      />
      <Slider
        label="字距"
        value={l.letterSpacing}
        min={-5}
        max={30}
        step={1}
        disabled={!l.enabled}
        display={`${l.letterSpacing} px`}
        onChange={v => onPatch({ lyrics: { letterSpacing: v } })}
      />
      <Slider
        label="当前行放大"
        value={Math.round(l.activeScale * 100)}
        min={80}
        max={160}
        step={1}
        disabled={!l.enabled}
        display={`${Math.round(l.activeScale * 100)}%`}
        onChange={v => onPatch({ lyrics: { activeScale: v / 100 } })}
      />
      <Slider
        label="上下文行字号"
        value={Math.round(l.contextScale * 100)}
        min={60}
        max={100}
        step={1}
        disabled={!l.enabled || !l.multiLine}
        display={`${Math.round(l.contextScale * 100)}%`}
        onChange={v => onPatch({ lyrics: { contextScale: v / 100 } })}
      />

      <div className="section__sub">特效</div>
      <Slider
        label="发光半径"
        value={l.glowBlur}
        min={0}
        max={60}
        step={1}
        disabled={!l.enabled || !l.glow}
        display={l.glowBlur === 0 ? '关闭' : `${l.glowBlur} px`}
        onChange={v => onPatch({ lyrics: { glowBlur: v } })}
      />
      <Slider
        label="描边宽度"
        value={l.strokeWidth}
        min={0}
        max={8}
        step={1}
        disabled={!l.enabled}
        display={l.strokeWidth === 0 ? '关闭' : `${l.strokeWidth} px`}
        onChange={v => onPatch({ lyrics: { strokeWidth: v } })}
      />
      <ColorField
        label="描边颜色"
        value={l.strokeColor}
        onChange={v => onPatch({ lyrics: { strokeColor: v } })}
      />
      <Slider
        label="淡入时长"
        value={l.fadeInMs}
        min={0}
        max={2000}
        step={50}
        disabled={!l.enabled}
        display={`${l.fadeInMs} ms`}
        onChange={v => onPatch({ lyrics: { fadeInMs: v } })}
      />
      <Slider
        label="呼吸幅度"
        value={Math.round(l.breathe * 1000) / 10}
        min={0}
        max={20}
        step={0.5}
        disabled={!l.enabled}
        display={l.breathe === 0 ? '关闭' : `${(l.breathe * 100).toFixed(1)}%`}
        onChange={v => onPatch({ lyrics: { breathe: v / 100 } })}
      />
      <Slider
        label="颜色漂移"
        value={Math.round(l.colorDrift * 100)}
        min={LIMITS.lyricColorDrift.min * 100}
        max={LIMITS.lyricColorDrift.max * 100}
        step={5}
        disabled={!l.enabled}
        display={l.colorDrift === 0 ? '关闭' : `${Math.round(l.colorDrift * 100)}%`}
        onChange={v => onPatch({ lyrics: { colorDrift: v / 100 } })}
      />
      <span className="field__hint">
        歌词颜色按很慢的周期自己变化；纯白文字会被染上一点色彩，否则看不出变化
      </span>
      <SwitchField
        label="切句消散"
        hint="旧的一句碎成粒子飘散；关掉更干净"
        checked={l.dissolve}
        onChange={v => onPatch({ lyrics: { dissolve: v } })}
      />
      <div className="lyric-actions">
        <button
          type="button"
          className="toast__action"
          title="不同歌词文件的时间轴基准往往不一致，这里只把当前偏移记给正在播的这首歌"
          onClick={() => void window.spectrum.lyrics.setOffset(l.offsetMs).then(refreshMatch)}
        >
          仅对当前歌曲生效
        </button>
        <button
          type="button"
          className="toast__action"
          onClick={() => void window.spectrum.lyrics.clearOffset().then(refreshMatch)}
        >
          清除单曲偏移
        </button>
      </div>
      <div className="section__sub">排版</div>
      <SelectField
        label="对齐方式"
        value={l.align}
        options={[
          { value: 'center', label: '居中' },
          { value: 'left', label: '靠左' },
          { value: 'right', label: '靠右' }
        ]}
        hint="歌词与歌曲名称会一起对齐"
        onChange={v => onPatch({ lyrics: { align: v as 'left' | 'center' | 'right' } })}
      />
      <SwitchField
        label="显示歌曲名称"
        hint="在歌词下方显示「歌名 — 歌手」，作为这一句归属的锚点"
        checked={l.showTitle}
        onChange={v => onPatch({ lyrics: { showTitle: v } })}
      />
      <Slider
        label="歌曲名称字号"
        value={l.titleFontSize}
        min={LIMITS.titleFontSize.min}
        max={LIMITS.titleFontSize.max}
        step={1}
        disabled={!l.enabled || !l.showTitle}
        display={`${l.titleFontSize} px`}
        onChange={v => onPatch({ lyrics: { titleFontSize: v } })}
      />
      <Slider
        label="歌名与歌词间距"
        value={l.titleGap}
        min={LIMITS.titleGap.min}
        max={LIMITS.titleGap.max}
        step={1}
        disabled={!l.enabled || !l.showTitle}
        display={`${l.titleGap} px`}
        onChange={v => onPatch({ lyrics: { titleGap: v } })}
      />
      <div className="section__sub">颜色与发光</div>
      <ColorField label="歌词颜色" value={l.color} onChange={v => onPatch({ lyrics: { color: v } })} />
      <SwitchField
        label="文字发光"
        hint="给歌词和歌名加一层辉光；关掉是纯文字，更贴壁纸"
        checked={l.glow}
        onChange={v => onPatch({ lyrics: { glow: v } })}
      />
      <ColorField
        label="发光颜色"
        value={l.glowColor}
        onChange={v => onPatch({ lyrics: { glowColor: v } })}
      />
      <div className="lyric-actions">
        <button
          type="button"
          className="toast__action"
          onClick={() => void window.spectrum.lyrics.openFolder()}
        >
          打开歌词目录
        </button>
        <button type="button" className="toast__action" onClick={() => void window.spectrum.lyrics.refresh()}>
          重新匹配
        </button>
      </div>
      <div className="lyric-actions">
        <button
          type="button"
          className="toast__action"
          title="指定音乐文件夹，程序会递归扫描其中的 .lrc 并自动匹配每首歌"
          onClick={() => void window.spectrum.lyrics.pickDir()}
        >
          添加歌词搜索目录
        </button>
      </div>
      {l.searchDirs.length > 0 && (
        <div className="lyric-dirs">
          {l.searchDirs.map(dir => (
            <div className="lyric-dirs__item" key={dir} title={dir}>
              <span className="lyric-dirs__path">{dir.split(/[\\/]/).pop() || dir}</span>
              <button
                type="button"
                className="lyric-dirs__remove"
                aria-label="移除"
                onClick={() => onPatch({ lyrics: { searchDirs: l.searchDirs.filter(d => d !== dir) } })}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <span className="field__hint">
        把与歌曲同名的 .lrc 放进该目录即可自动同步，例如「歌手 - 歌名.lrc」或「歌名.lrc」
      </span>
    </section>
  )
}

/**
 * 分区标题 + 重置。
 *
 * 每个分区都有一组参数，调乱之后逐个找回太费劲；
 * 这里一键恢复该分区的默认值（不影响其它分区）。
 * 没有可重置内容的分区不传 onReset，就不渲染按钮 ——
 * 一个点了没反应的「重置」比没有更糟。
 */
export function SectionHead({ title, onReset }: { title: string; onReset?: () => void }): React.ReactElement {
  /*
   * 点击后短暂显示「已重置」。
   *
   * 重置最常见的困惑是「点了没反应」—— 因为目标值常常本来就等于当前值，
   * 界面不会有任何变化。给一个明确的短反馈，用户才知道按钮是好的。
   */
  const [done, setDone] = useState(false)
  const timerRef = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    },
    []
  )
  const handler = (): void => {
    onReset?.()
    setDone(true)
    if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      setDone(false)
    }, 900)
  }

  return (
    <div className="section__head">
      <h2 className="section__title">{title}</h2>
      {onReset && (
        <button
          type="button"
          className={`section__reset${done ? ' is-done' : ''}`}
          onClick={handler}
          title={`恢复${title}的默认值`}
        >
          {done ? '已重置' : '重置'}
        </button>
      )}
    </div>
  )
}

/**
 * 开机自启：显示的是**系统里的真实状态**，而不是设置里的值。
 *
 * 两者会不一致 —— 用户可以在任务管理器「启动」页里禁用这一项，
 * 此时设置仍写着 true。只读设置会让人以为「明明关了怎么还开机启动」。
 * 所以这里直接向主进程查询，切换后也以系统返回的结果为准。
 */
function AutoLaunchField(): React.ReactElement {
  const [state, setState] = useState<{
    enabled: boolean
    command: string
    path: string
    args: string[]
    packaged: boolean
  } | null>(null)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(() => {
    void window.spectrum.system.autoLaunchState().then(setState)
  }, [])

  useEffect(() => {
    refresh()
    // 用户可能刚从任务管理器改过，回到这个面板时重新读一次
    const t = setInterval(refresh, 3000)
    return () => clearInterval(t)
  }, [refresh])

  const toggle = async (want: boolean): Promise<void> => {
    setBusy(true)
    try {
      const result = await window.spectrum.system.setAutoLaunch(want)
      setState(s => (s ? { ...s, enabled: result.enabled } : s))
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const on = state?.enabled ?? false

  return (
    <>
      <SwitchField
        label="开机自启"
        hint="登录 Windows 后自动运行，静默驻留托盘不弹窗"
        checked={on}
        disabled={busy}
        onChange={v => void toggle(v)}
      />
      <div className="field field--row">
        <span className="field__label">当前状态</span>
        <span className="field__value" style={{ color: on ? 'var(--accent)' : undefined }}>
          {state === null ? '读取中…' : on ? '已启用' : '未启用'}
        </span>
      </div>
      {on && (
        <div className="lyric-actions">
          <button type="button" className="toast__action" disabled={busy} onClick={() => void toggle(false)}>
            取消开机自启
          </button>
          <button
            type="button"
            className="toast__action"
            title="打开 Windows 的启动应用列表，可在这里彻底禁用"
            onClick={() => void window.spectrum.system.openStartupSettings()}
          >
            系统启动项…
          </button>
        </div>
      )}
      {state && !state.packaged && (
        <div className="hint-block">
          当前是开发模式，注册的是 Electron 本体而非打包后的程序。
          排查时可在任务管理器的「启动」页确认实际条目。
        </div>
      )}
    </>
  )
}
