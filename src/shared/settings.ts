import type { FFT_SIZES, FPS_LIMITS } from './constants'

export type FftSize = (typeof FFT_SIZES)[number]
export type FpsLimit = (typeof FPS_LIMITS)[number]

export interface GradientColors {
  /** 当前选用的调色板 id；手动改色后变为 'custom' */
  palette: PaletteId
  /**
   * 渐变主体色标（2..8 个），按顺序从画面左到右均布。
   * 至少两个，否则构不成渐变。
   */
  stops: string[]
  /** 画面两端渐隐带里的颜色 */
  edge: string
  /**
   * 居中亮核的颜色。空字符串表示沿用渐变末端色。
   *
   * 单独留一个字段是因为有些主题的柱体是深色（比如银线），
   * 但亮核必须是亮的，否则整条基线看不见。
   */
  core: string
  /**
   * 高能配色：情绪值升高时从 stops 平滑过渡到这套色标。
   * 'none' 表示不做情绪变色，始终用 stops。
   */
  hotPalette: PaletteId | 'none'
}

/** 色标数量上下限 */
export const STOP_LIMITS = { min: 2, max: 8 } as const

/** 取渐变的首色与尾色，供光晕/粒子等只需要两端的场景使用 */
export function gradientEnds(colors: GradientColors): { first: string; last: string } {
  const stops = colors.stops
  const first = stops[0] ?? '#2f6bff'
  const last = stops[stops.length - 1] ?? first
  return { first, last }
}

/**
 * 把两个色标数组按比例混合。
 *
 * 用于情绪驱动配色：安静时用主配色，嗨起来逐渐切到"高能配色"。
 * 两组色标数量可能不同，先按较少的一组对齐再逐位插值，
 * 数量不一致时多余的一端取最近的色标，避免出现突兀的跳色。
 */
export function mixStops(base: readonly string[], other: readonly string[], t: number): string[] {
  const k = Math.min(1, Math.max(0, t))
  if (k <= 0 || other.length === 0) return [...base]
  const n = Math.max(base.length, other.length)
  const pick = (list: readonly string[], i: number): string => {
    if (list.length === 0) return '#ffffff'
    const idx = Math.round((i / Math.max(1, n - 1)) * (list.length - 1))
    return list[Math.min(list.length - 1, idx)]
  }
  const out: string[] = []
  for (let i = 0; i < n; i++) out.push(mixHexColor(pick(base, i), pick(other, i), k))
  return out
}

/** 两个 #rrggbb 之间线性插值 */
export function mixHexColor(a: string, b: string, t: number): string {
  const parse = (hex: string): [number, number, number] => {
    const m = /^#([0-9a-fA-F]{6})$/.exec(hex)
    if (!m) return [255, 255, 255]
    const v = parseInt(m[1], 16)
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
  }
  const [r1, g1, b1] = parse(a)
  const [r2, g2, b2] = parse(b)
  const k = Math.min(1, Math.max(0, t))
  const to = (x: number, y: number): string =>
    Math.round(x + (y - x) * k)
      .toString(16)
      .padStart(2, '0')
  return `#${to(r1, r2)}${to(g1, g2)}${to(b1, b2)}`
}

/**
 * 精选调色板。
 * 每一组都按"低→高"配好冷暖和明度落差，避免两端过于接近导致画面发闷。
 */
export const PALETTES = [
  {
    id: 'aurora',
    name: '极光',
    stops: ['#2f6bff', '#3a7dff', '#3f9bff', '#34c4f5', '#26dcd0', '#22e0c0'],
    edge: '#dfe8f5'
  },
  {
    id: 'neon',
    name: '霓虹',
    stops: ['#7b3ff2', '#9a3cf0', '#bb3ce8', '#d63ad8', '#2ad8c8', '#00f0d0'],
    edge: '#e6dcff'
  },
  {
    id: 'ember',
    name: '余烬',
    stops: ['#ff4d6d', '#ff5f5a', '#ff7249', '#ff8a44', '#ffa03c', '#ffb03a'],
    edge: '#ffe4c9'
  },
  {
    id: 'ocean',
    name: '深海',
    stops: ['#0f52ba', '#1568c8', '#1f86d0', '#2aa8c8', '#3cc8bc', '#4ee6bb'],
    edge: '#cfe4ff'
  },
  {
    id: 'sakura',
    name: '樱',
    stops: ['#f25fb0', '#e860bc', '#d466c8', '#b96dd4', '#9a74e6', '#7f7bff'],
    edge: '#ffe1ee'
  },
  {
    id: 'forest',
    name: '苔原',
    stops: ['#127a6b', '#218c62', '#35a05a', '#57b44e', '#85c946', '#b6e04a'],
    edge: '#e2f3cf'
  },
  {
    id: 'violet',
    name: '暗紫',
    stops: ['#5b2fd1', '#7433d9', '#8f3ae0', '#ab3fe4', '#c846e6', '#e94fd0'],
    edge: '#e8d9ff'
  },
  {
    id: 'ice',
    name: '冰隙',
    stops: ['#2fa8ff', '#4fbaff', '#6fcbff', '#8fd9ff', '#b0e8ff', '#d5f3ff'],
    edge: '#f2fbff'
  },
  {
    id: 'cyber',
    name: '赛博',
    stops: ['#ff2e97', '#ee35a5', '#d23cb8', '#a844cc', '#4f7ce8', '#00e5ff'],
    edge: '#ffe3f5'
  },
  {
    id: 'copper',
    name: '赤铜',
    stops: ['#b8461f', '#c8592a', '#d96e33', '#e8833c', '#f0a04e', '#ffc46b'],
    edge: '#ffeeda'
  },
  {
    id: 'lilac',
    name: '丁香',
    stops: ['#8f7bff', '#a184ff', '#b491ff', '#c79bff', '#e3a0f0', '#ffb3e6'],
    edge: '#f3ecff'
  },
  {
    id: 'jade',
    name: '翡翠',
    stops: ['#00b894', '#1cc48a', '#3acf80', '#5ed976', '#8ce87e', '#e6ff9a'],
    edge: '#eafff4'
  },
  {
    id: 'sand',
    name: '沙丘',
    stops: ['#c98a3c', '#d59a4c', '#e0aa5c', '#eabb6c', '#f2d07e', '#f7e6a3'],
    edge: '#fff8e7'
  },
  {
    id: 'abyss',
    name: '深渊',
    stops: ['#1b2a8f', '#1a3fa8', '#1555c0', '#0f72d4', '#0696e8', '#00c6ff'],
    edge: '#cfe9ff'
  },
  {
    id: 'mono',
    name: '素白',
    stops: ['#8f9aa8', '#9ea8b5', '#aeb7c2', '#bfc7d0', '#dfe4ea', '#ffffff'],
    edge: '#ffffff'
  },
  {
    id: 'rainbow',
    name: '虹彩',
    stops: ['#ff4d6d', '#ff7a5c', '#ffc24d', '#b4ff4d', '#4dffb0', '#4dd2ff'],
    edge: '#fff3d6'
  },
  {
    id: 'spectrum',
    name: '光谱',
    stops: ['#ff2e97', '#ff6b5c', '#ffc24d', '#9dff5c', '#33ffb0', '#00e5ff'],
    edge: '#eafaff'
  },
  {
    id: 'twilight',
    name: '暮色',
    stops: ['#2b1b6b', '#4a2480', '#6b2f92', '#8e3f9e', '#c96a8c', '#ff9a6b'],
    edge: '#ffe7d6'
  }
] as const

export type PaletteId = (typeof PALETTES)[number]['id'] | 'custom'

export const PALETTE_IDS = [...PALETTES.map(p => p.id), 'custom'] as const

/**
 * 频谱形态。
 * bars 是经典的对称柱；其余几种改变"每一帧画什么"，
 * 让同一份频谱数据呈现完全不同的观感。
 */
export type SpectrumShape =
  | 'bars'
  | 'stereo'
  | 'dots'
  | 'line'
  | 'blocks'
  | 'radial'
  | 'spiral'
  | 'ridge'
  | 'fork'
  | 'cloud'
  | 'beads'
  | 'spokes'
  | 'area'
  | 'arcs'
  | 'tiles'
  | 'ripples'

export const SPECTRUM_SHAPES = [
  'bars',
  'stereo',
  'dots',
  'line',
  'blocks',
  'radial',
  'spiral',
  'ridge',
  'fork',
  'cloud',
  'beads',
  'spokes',
  'area',
  'arcs',
  'tiles',
  'ripples'
] as const

export const SHAPE_LABELS: Record<SpectrumShape, string> = {
  bars: '对称柱',
  stereo: '立体柱',
  dots: '光点',
  line: '声波线',
  blocks: '方格',
  radial: '环形',
  spiral: '螺旋',
  ridge: '山脊',
  fork: '分叉',
  cloud: '点阵云',
  beads: '串珠',
  spokes: '放射条',
  area: '声波面',
  arcs: '同心弧',
  tiles: '点阵屏',
  ripples: '涟漪'
}

/** 叠加形态的可选值：'none' 表示只画主形态 */
export type OverlayShape = SpectrumShape | 'none'

export const OVERLAY_SHAPES = ['none', ...SPECTRUM_SHAPES] as const

/**
 * 柱体轮廓变体。只改每根柱的 path 形状，
 * 纵向渐变、柱顶高光、外发光等既有逻辑全部保留。
 */
export type BarStyle = 'flat' | 'blade' | 'trapezoid' | 'segmented'

export const BAR_STYLES = ['flat', 'blade', 'trapezoid', 'segmented'] as const

export const BAR_STYLE_LABELS: Record<BarStyle, string> = {
  flat: '等宽',
  blade: '刀刃',
  trapezoid: '梯形',
  segmented: '分段'
}

/** 整体排布。center 是上下对称居中；bottom 贴画布底边向上生长 */
export type LayoutMode = 'center' | 'bottom'

export const LAYOUT_MODES = ['center', 'bottom'] as const

export const LAYOUT_MODE_LABELS: Record<LayoutMode, string> = {
  center: '居中对称',
  bottom: '贴底生长'
}

/**
 * 通用外形修饰。作用在边缘上，不改变主体几何，
 * 因此可以对任意形态开启。
 */
export interface EdgeStyle {
  /** 外轮廓独立描边 */
  outline: boolean
  /** 只画外框、内部空心 */
  hollow: boolean
}

/**
 * 背景三态：
 * - transparent 完全透明，看到真实桌面壁纸（不使用底色与模糊）
 * - glass       半透明毛玻璃 + 系统 acrylic
 * - solid       不透明纯色板
 */
export type BackgroundMode = 'transparent' | 'glass' | 'solid'

export const BACKGROUND_MODES = ['transparent', 'glass', 'solid'] as const

/**
 * 舞台背景：为频谱专门做的底图。
 *
 * 与 BackgroundMode 的区别：mode 决定「窗口透不透明」，
 * stage 决定「透出来的是什么」。桌面部件默认透明，
 * 但很多人希望画面本身有氛围，而不是把桌面糊掉。
 */
export type StageBackground =
  | 'none'
  | 'night'
  | 'aurora'
  | 'ember'
  | 'deep'
  | 'mono'
  /** 冷灰玻璃：参考图那种冷色金属底，配合细密频谱最像样 */
  | 'glass'
  /** 纸面：近白灰、带极轻噪点，适合深色细线频谱 */
  | 'paper'
  /** 钴蓝：中灰蓝径向底，中心略亮，衬环形频谱 */
  | 'cobalt'
  /** 星云：深空紫蓝云团 + 星点 */
  | 'nebula'
  /** 纸墨：暖米色纸面 + 斜向光带 */
  | 'inkpaper'
  /** 网格：近黑底 + 极淡的青色网格线 */
  | 'grid'

export const STAGE_BACKGROUNDS = [
  'none',
  'night',
  'aurora',
  'ember',
  'deep',
  'mono',
  'glass',
  'paper',
  'cobalt',
  'nebula',
  'inkpaper',
  'grid'
] as const

export const STAGE_BACKGROUND_LABELS: Record<StageBackground, string> = {
  none: '无（完全透明）',
  night: '夜空',
  aurora: '极光',
  ember: '余烬',
  deep: '深水',
  mono: '纯色',
  glass: '玻璃',
  paper: '纸面',
  cobalt: '钴蓝',
  nebula: '星云',
  inkpaper: '纸墨',
  grid: '网格'
}

export interface BackgroundSettings {
  mode: BackgroundMode
  /** 毛玻璃模糊半径；transparent / solid 下不生效，但数值保留 */
  blur: number
  tint: string
  /** 底色不透明度；只在 glass 下生效，transparent / solid 下由 mode 决定 */
  tintOpacity: number
  /** 舞台背景底图 */
  stage: StageBackground
  /**
   * 主题背景的不透明度。
   *
   * 这是**主题自带的底色**，默认不透明（1）—— 主题要成立，
   * 底色就该是实的。它和用户上传的壁纸是两回事，
   * 两者的透明度互不影响。
   */
  stageOpacity: number
  /**
   * 用户壁纸的不透明度 0..1。
   *
   * 与 stageOpacity 分开：壁纸是用户自己的图，想让它透出桌面、
   * 或者压暗当背景，都由这个值控制，不动主题背景。
   */
  imageOpacity: number
  /** 背景色跟随当前频谱配色，而不是用预设的固定色 */
  stageFollowPalette: boolean
  /**
   * 用户自选的壁纸图片绝对路径。
   *
   * 设置里只存路径不存数据：图片可能有几 MB，塞进 settings.json
   * 会让每次改设置都写一个巨大的文件。渲染层需要时按路径取。
   * 有值时它优先于主题自带的背景。
   */
  customImage: string | null
}

export interface ParticleSettings {
  enabled: boolean
  /** 强度 0..1，映射到发射率与存活上限 */
  intensity: number
  /*
   * 下面六项是**全局倍率**，1 = 保持基准手感。
   *
   * 五类粒子各自的物理参数是精心配平的，直接暴露绝对值很容易调乱。
   * 用倍率既能自由拉伸，又保证拖动时始终有合理的基础形态。
   */
  /** 尺寸倍率 0.2–3 */
  size: number
  /** 速度倍率 0.2–3 */
  speed: number
  /** 寿命倍率 0.2–3 */
  life: number
  /** 扩散角倍率 0–3，越大越发散 */
  spread: number
  /** 重力倍率 -2–3：负值翻转为上浮 */
  gravity: number
  /** 亮度倍率 0.2–3 */
  lum: number
}

/** 视觉特效开关与强度，全部渲染层实现 */
export interface EffectSettings {
  /** 柱顶辉光：越响越亮，霓虹质感 */
  bloom: boolean
  /** 峰值保持：柱顶短暂停留的亮块 */
  peakHold: boolean
  /** 颜色随频率变化：低频偏蓝紫，高频偏青绿 */
  spectrumColor: boolean
  /** 底部中央的背景光晕，呼吸感 */
  aura: boolean
  /** 柱内能量流光 */
  energyFlow: boolean
  /** 叠加的平滑声波曲线 */
  waveform: boolean
  /** 景深模糊：边缘轻模糊 */
  depthBlur: boolean
  /** 整体特效强度 0..1 */
  intensity: number
  /** 随音乐情绪自动调节特效强度：嗨的更炫，静的更平缓 */
  adaptive: boolean
  /** 节拍涟漪：检测到鼓点时从中心扩散光波 */
  ripple: boolean
  /** 柱体纵向渐变：顶部亮、底部暗，增强立体感 */
  verticalGradient: boolean
  /** 柱体回弹：峰值时冲过头再弹回，动感来源 */
  bounce: boolean
  /**
   * 整体柔光：把画好的频谱缩小、模糊后叠回去。
   *
   * 逐柱辉光只是"每根柱子自己的小光圈"，拼在一起仍然是硬边的图形；
   * 这一层是整幅画面的光晕，柱子之间会互相晕染，才是「发光体」的观感。
   * 浅色背景上自动跳过（相加混合会把浅底烧成白色）。
   */
  glow: boolean
  /**
   * 各特效的细调参数。
   *
   * 开关只决定「有没有」，这里决定「多大 / 多快 / 多亮」。
   * 全部是相对倍率（1 = 标准），换分辨率、换形态都不用重调。
   */
  tuning: EffectTuning
}

/**
 * 特效细调。每一项都是相对倍率而非绝对像素：
 * 用户不需要知道屏幕多大，1 就代表程序认为合适的大小。
 * 范围统一 0..3，两端留足（0 等于关掉，3 等于夸张）。
 */
export interface EffectTuning {
  /** 柱顶辉光半径倍率 */
  bloomSize: number
  /** 柱顶辉光亮度倍率 */
  bloomBright: number
  /** 峰值块下落速度倍率（越大越快） */
  peakFall: number
  /** 峰值块保持时长倍率 */
  peakHold: number
  /** 冲击波最大半径倍率 */
  rippleSize: number
  /** 冲击波生命周期倍率（越大扩得越远越慢） */
  rippleLife: number
  /** 冲击波单次触发的柱子数（1..3） */
  rippleCount: number
  /** 光晕亮度倍率 */
  auraStrength: number
  /** 光晕半径倍率 */
  auraSize: number
  /** 回弹力度：越大冲得越过 */
  bounceStrength: number
  /** 整体柔光的扩散半径倍率 */
  glowSize: number
  /** 整体柔光的亮度倍率 */
  glowStrength: number
  /**
   * 鼓点冲击：命中鼓点时亮度与尺寸的额外抬升倍率。
   *
   * 0 等于完全跟着能量走、不理会鼓点；调大则重拍更"炸"。
   * 这一项决定了画面跟音乐的紧密度，是律动感的主要来源。
   */
  beatStrength: number
}

export type ThemeId =
  | 'midnight-glass'
  | 'halo-ring'
  | 'silver-line'
  | 'nebula'
  | 'night-tower'
  | 'dot-ring'
  | 'ink-paper'
  | 'neon-grid'
  | 'led-matrix'
  | 'ripple-pond'

export const THEME_IDS = [
  'midnight-glass',
  'halo-ring',
  'silver-line',
  'nebula',
  'night-tower',
  'dot-ring',
  'ink-paper',
  'neon-grid',
  'led-matrix',
  'ripple-pond'
] as const

export interface AppearanceSettings {
  /**
   * 当前套用的主题 id；null 表示没套主题，各分区重置回到出厂默认。
   *
   * 有了这个字段，「重置」才有依据：套了主题就回到该主题的样子，
   * 否则回到出厂值。用户自己改过的参数不会被记住，
   * 但随时可以一键回到主题 —— 这正是用户要的行为。
   */
  theme: ThemeId | null
  /** 频谱形态 */
  shape: SpectrumShape
  /**
   * 叠加形态：与主形态**同时**绘制，用来组合出单形态做不出的画面
   * （例如「对称柱 + 声波面」= 柱体从一片发光的面里长出来）。
   * 'none' 表示不叠加。
   */
  shape2: OverlayShape
  /** 叠加形态的不透明度 0..1 */
  shape2Opacity: number
  /** 柱体轮廓变体（对柱状类形态生效） */
  barStyle: BarStyle
  /** 整体排布 */
  layoutMode: LayoutMode
  /** 上下对称。关闭后只画上半部分，节省画面空间（仅居中布局有效） */
  mirror: boolean
  /** 通用边缘修饰 */
  edge: EdgeStyle
  barWidth: number
  barGap: number
  barRadius: number
  /**
   * 频谱在窗口内的水平偏移，**单位是像素**（正=向右）。
   * 用像素而不是比例：比例滑块一格就是十几个像素，微调不了。
   */
  offsetX: number
  /** 垂直偏移，单位像素（正=向下） */
  offsetY: number
  /**
   * 频谱在窗口内的大小比例（0.3..1.5）。
   *
   * 与 system.fillRatio 的区别：fillRatio 改的是**窗口**大小，
   * 这个改的是**图形**在窗口里占多大。窗口铺满屏幕但想留白，用它。
   */
  scale: number
  /** 整体不透明度 0..1，作用在画布合成层 */
  opacity: number
  /** 边缘渐隐带宽度，占画布宽度的比例 */
  edgeFade: number
  gradient: GradientColors
  background: BackgroundSettings
  particles: ParticleSettings
  effects: EffectSettings
}

/** 预设名字与数量的上限 */
export const PRESET_LIMITS = { nameMax: 24, listMax: 24 } as const

/**
 * 一套保存下来的外观预设。
 *
 * 预设只存外观（形态 / 配色 / 背景 / 特效 / 粒子），不动音频、系统与歌词 ——
 * 那些属于「这台电脑的环境」，换一套风格不该牵连它们。
 */
export interface PresetEntry {
  id: string
  name: string
  appearance: AppearanceSettings
}

export interface PresetSettings {
  /** 用户保存的全部预设 */
  list: PresetEntry[]
  /** 当前正在使用的预设 id；套用后又手动改过任何外观项则置空 */
  activeId: string | null
  /**
   * 套用主题前自动存下的自定义外观。
   *
   * 主题会整体覆盖外观参数，没有这份快照的话，
   * 用户点「不使用主题」只能回到出厂默认，自己调好的那套就永久丢了。
   */
  custom: AppearanceSettings | null
}

/** 预设补丁：整份替换，不做逐项合并（列表与快照都是整体语义） */
export interface PresetPatch {
  list?: PresetEntry[]
  activeId?: string | null
  custom?: AppearanceSettings | null
}

export interface AudioSettings {
  /** 低切频率（高通），Hz */
  minFreq: number
  /** 高切频率（低通），Hz */
  maxFreq: number
  gainDb: number
  smoothing: number
  fftSize: FftSize
  /** null 表示跟随系统默认输出 */
  inputSourceId: string | null
}

/** 歌词覆盖层 */
export interface LyricsSettings {
  enabled: boolean
  /** 字号，px */
  fontSize: number
  /** 垂直位置：0=顶部，1=底部 */
  position: number
  /** 时间轴微调，毫秒；正值让歌词提前 */
  offsetMs: number
  /** 显示翻译/副行（LRC 里同一时间多条时） */
  showTranslation: boolean
  /** 是否在歌词下方显示歌曲名称 */
  showTitle: boolean
  /** 歌曲名称字号，px */
  titleFontSize: number
  /** 歌词与歌曲名称之间的间距，px */
  titleGap: number
  /** 歌词水平对齐 */
  align: 'left' | 'center' | 'right'
  /** 歌词主色 */
  color: string
  /** 是否给文字加发光描边；关掉是纯文字，更清爽 */
  glow: boolean
  /** 发光颜色 */
  glowColor: string
  /**
   * 多行显示：同时画出上下文，当前行高亮、其余按阶梯渐隐。
   *
   * 只显示一行时用户看不到「下一句是什么」，观感更像字幕而非歌词。
   * 多行预览是主流播放器的标配。
   */
  multiLine: boolean
  /** 每侧额外显示几行（1-4），仅多行模式有效 */
  contextLines: number
  /** 行间距，px */
  lineGap: number
  /**
   * 上下文行的可见程度 0..1。
   * 0 = 前后行完全看不见（等于单行），1 = 与当前行同样明显。
   */
  contextFade: number
  /**
   * 逐字高亮（卡拉OK）。
   *
   * LRC 只有行级时间，没有字级时间，所以按「这一行的持续时长」
   * 在字符间均分推进——不是精确的演唱对齐，但视觉上跟得上节奏。
   */
  karaoke: boolean
  /** 卡拉OK 已唱部分的颜色 */
  karaokeColor: string
  /** 字重 300-900 */
  fontWeight: number
  /** 字体族；空串表示用内置的默认字体栈 */
  fontFamily: string
  /** 字符间距，px；负值收紧，正值放松 */
  letterSpacing: number
  /** 当前行放大倍率 0.8-1.6，用来和上下文拉开主次 */
  activeScale: number
  /** 上下文行相对当前行的字号比例 0.6-1 */
  contextScale: number
  /** 文字阴影强度 0..100，越大在亮背景上越清楚 */
  shadow: number
  /** 发光半径 0..60；0 等于不发光 */
  glowBlur: number
  /** 描边宽度 0..8；0 等于不描边 */
  strokeWidth: number
  /** 描边颜色 */
  strokeColor: string
  /** 新句淡入时长，毫秒 */
  fadeInMs: number
  /** 切句时是否让旧文字碎成粒子 */
  dissolve: boolean
  /** 文字背后暗色底衬的不透明度 0..100 */
  plate: number
  /** 底衬颜色 */
  plateColor: string
  /** 底衬圆角，px */
  plateRadius: number
  /**
   * 当前行的呼吸缩放幅度 0..0.2。
   *
   * 静止的文字会显得呆板，极轻微的缩放让它在播放时"活着"，
   * 幅度必须很小，否则会晕。
   */
  breathe: number
  /**
   * 歌词颜色缓慢漂移的幅度 0..1。
   *
   * 0 = 关闭（始终用设置里的颜色）。大于 0 时主色、卡拉OK 色与发光色
   * 会按一个很慢的周期在色相上左右摆动；纯白这类没有色相的颜色会被染上
   * 一点随时间变化的色彩，否则「变色」根本看不出来。
   */
  colorDrift: number
  /**
   * 每首歌手动指定的歌词文件。
   * 键是归一化后的「歌名 + 歌手」，值是 .lrc 的绝对路径。
   *
   * 自动匹配不可能百分百准确：同一首歌可能有 Live/Remix/翻唱多个版本，
   * 播放器报的歌名也可能带后缀。匹配错了或匹配不上时，用户从候选里点一下，
   * 选择记在这里，下次再放同一首歌就直接用，不必重新点。
   */
  overrides: Record<string, string>
  /**
   * 每首歌单独的时间轴偏移（键与 overrides 相同）。
   *
   * 为什么需要：不同 LRC 的时间轴基准并不一致（翻录、Live、Remaster 版很常见），
   * 一个全局偏移永远只能对上一部分歌。让每首歌记住自己的偏移量，
   * 才是真正解决"有的早有的晚"的办法。
   */
  offsetOverrides: Record<string, number>
  /**
   * 额外的歌词搜索目录。
   * 音乐文件所在文件夹通常就放着同名 .lrc，
   * 这里配上目录后程序会扫描并建立索引，不用再手工复制到 lyrics 目录。
   */
  searchDirs: string[]
  /**
   * 本地找不到歌词时，是否去酷狗的歌词接口按「歌手 - 歌名」下载。
   *
   * 关闭时只认本地文件。开启后每次换歌可能向酷狗发一次查询（歌名 + 歌手），
   * 下载到的歌词会存进本地歌词目录，之后离线也能用。
   */
  online: boolean
  /**
   * 实时同步酷狗客户端的本地歌词。
   *
   * 开启后程序会盯着酷狗的歌词缓存目录：有新歌词就解密（KRC → LRC）并导入
   * 程序的歌词目录，当前播放的歌立刻就能显示。全程只读本机文件，不联网。
   */
  kugouSync: boolean
}

/** 窗口在桌面上的位置与大小，单位是 DIP（设备无关像素） */
export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface SystemSettings {
  fpsLimit: FpsLimit
  autoLaunch: boolean
  /** 窗口是否置顶（'screen-saver' 层级） */
  alwaysOnTop: boolean
  /** 鼠标穿透：默认穿透，指针进入频谱区域时临时唤醒交互 */
  mousePassthrough: boolean
  /**
   * 窗口占屏幕工作区的比例（0.3..1）。
   * 1 表示铺满整屏；桌面太乱时可以调小。
   */
  fillRatio: number
  /** 上次的位置与大小；null 表示首次运行，用默认值并居中 */
  windowBounds: WindowBounds | null
  /**
   * 锁定：窗口常驻，任何操作都不能隐藏/关闭它，只有解锁后才可操作。
   * 避免误触把频谱关掉后找不到。
   */
  locked: boolean
  /**
   * 掉帧时自动降画质：连续多个采样窗口帧率过低就减少粒子、关掉昂贵特效。
   * 关掉后维持完整画质，只观测不干预。
   */
  autoDegrade: boolean
  /**
   * 设置窗口自身的不透明度 0.35..1。
   * 调低后可以透过设置面板看到背后的频谱，边调参数边看效果。
   */
  settingsOpacity: number
  /**
   * 频谱窗口铺在哪块屏幕上；null 表示主屏。
   *
   * 存的是 Electron 的 display id：拔掉那块屏时找不到就回退主屏。
   */
  displayId: number | null
}

export interface AppSettings {
  version: 1
  appearance: AppearanceSettings
  audio: AudioSettings
  system: SystemSettings
  lyrics: LyricsSettings
  presets: PresetSettings
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] }

/**
 * 设置补丁：只带需要修改的字段。
 *
 * presets 单独定义补丁类型：预设条目必须是**完整**的外观，
 * 用 DeepPartial 会让「导入一份预设」变成逐字段合并的半成品。
 */
export type SettingsPatch = Omit<DeepPartial<AppSettings>, 'version' | 'presets'> & {
  presets?: PresetPatch
}

/** 各数值项的取值范围，UI 滑块与落盘校验共用 */
export const LIMITS = {
  barWidth: { min: 2, max: 40 },
  barGap: { min: 0, max: 24 },
  barRadius: { min: 0, max: 20 },
  edgeFade: { min: 0, max: 0.45 },
  opacity: { min: 0.1, max: 1 },
  settingsOpacity: { min: 0.35, max: 1 },
  fillRatio: { min: 0.3, max: 1 },
  // 偏移改用像素：百分比滑块在 1920 宽屏上一格就是 19px，
  // 手感太糙；像素步进 5px 才能微调。
  offsetPx: { min: -300, max: 300 },
  scale: { min: 0.3, max: 1.5 },
  titleFontSize: { min: 10, max: 48 },
  titleGap: { min: 0, max: 60 },
  backgroundBlur: { min: 0, max: 60 },
  backgroundOpacity: { min: 0, max: 1 },
  particleIntensity: { min: 0, max: 1 },
  effectIntensity: { min: 0, max: 1 },
  lyricFontSize: { min: 12, max: 48 },
  lyricPosition: { min: 0, max: 1 },
  lyricColorDrift: { min: 0, max: 1 },
  // 延迟可能非常大（蓝牙耳机、投屏、声卡缓冲），给到 ±15 秒。
  // 范围宽不是为了让人盲猜，而是因为"每首歌单独偏移"需要足够的余量。
  lyricOffset: { min: -15000, max: 15000 },
  minFreq: { min: 20, max: 1000 },
  maxFreq: { min: 1000, max: 20000 },
  // 放宽到 ±40dB：原区间对安静音源或需要夸张视觉效果时都不够用
  gainDb: { min: -40, max: 40 },
  smoothing: { min: 0, max: 0.95 },
  /** 窗口尺寸下限，与 MainWindow 的 minWidth/minHeight 保持一致 */
  windowWidth: { min: 560, max: 8000 },
  windowHeight: { min: 280, max: 8000 },
  /** 坐标绝对值上限，超出视为非法（多屏叠加也远小于此值） */
  windowCoord: { min: -32000, max: 32000 }
} as const

export const DEFAULT_SETTINGS: AppSettings = {
  version: 1,
  appearance: {
    theme: null,
    shape: 'bars',
    shape2: 'none',
    shape2Opacity: 0.55,
    barStyle: 'flat',
    layoutMode: 'center',
    mirror: true,
    edge: { outline: false, hollow: false },
    barWidth: 6,
    barGap: 4,
    barRadius: 3,
    opacity: 0.75,
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    edgeFade: 0.18,
    gradient: {
      palette: 'aurora',
      stops: ['#2f6bff', '#3a7dff', '#3f9bff', '#34c4f5', '#26dcd0', '#22e0c0'],
      edge: '#dfe8f5',
      core: '',
      hotPalette: 'none'
    },
    background: {
      mode: 'transparent',
      blur: 24,
      tint: '#0b1020',
      tintOpacity: 0.45,
      stage: 'none',
      stageOpacity: 1,
      stageFollowPalette: false,
      imageOpacity: 1,
      customImage: null
    },
    particles: {
      enabled: true,
      intensity: 0.5,
      size: 1,
      speed: 1,
      life: 1,
      spread: 1,
      gravity: 1,
      lum: 1
    },
    effects: {
      bloom: true,
      peakHold: true,
      spectrumColor: true,
      aura: true,
      energyFlow: true,
      waveform: true,
      depthBlur: true,
      intensity: 0.7,
      adaptive: true,
      ripple: true,
      verticalGradient: true,
      bounce: true,
      glow: true,
      tuning: {
        bloomSize: 1,
        bloomBright: 1,
        peakFall: 1,
        peakHold: 1,
        rippleSize: 1,
        rippleLife: 1,
        rippleCount: 2,
        auraStrength: 1,
        auraSize: 1,
        bounceStrength: 1,
        glowSize: 1,
        glowStrength: 1,
        beatStrength: 1
      }
    }
  },
  audio: {
    minFreq: 40,
    maxFreq: 16000,
    gainDb: 0,
    smoothing: 0.6,
    fftSize: 2048,
    inputSourceId: null
  },
  system: {
    fpsLimit: 60,
    autoLaunch: true,
    alwaysOnTop: true,
    mousePassthrough: true,
    fillRatio: 1,
    windowBounds: null,
    locked: true,
    autoDegrade: true,
    settingsOpacity: 0.92,
    displayId: null
  },
  lyrics: {
    enabled: true,
    fontSize: 22,
    position: 0.78,
    offsetMs: 0,
    showTranslation: true,
    showTitle: true,
    titleFontSize: 18,
    titleGap: 14,
    align: 'center',
    color: '#ffffff',
    glow: true,
    glowColor: '#8cdcff',
    multiLine: true,
    contextLines: 2,
    lineGap: 10,
    contextFade: 0.45,
    karaoke: true,
    karaokeColor: '#8cdcff',
    fontWeight: 600,
    fontFamily: '',
    letterSpacing: 0,
    activeScale: 1,
    contextScale: 0.86,
    shadow: 60,
    glowBlur: 16,
    strokeWidth: 0,
    strokeColor: '#000000',
    fadeInMs: 350,
    dissolve: true,
    plate: 0,
    plateColor: '#000000',
    plateRadius: 10,
    breathe: 0.02,
    colorDrift: 0.4,
    online: false,
    kugouSync: false,
    overrides: {},
    offsetOverrides: {},
    searchDirs: []
  },
  presets: {
    list: [],
    activeId: null,
    custom: null
  }
}

/** 按 id 取调色板色标；'custom' 或未知 id 返回 null */
export function paletteColors(id: PaletteId): { stops: string[]; edge: string } | null {
  const found = PALETTES.find(p => p.id === id)
  if (!found) return null
  return { stops: [...found.stops], edge: found.edge }
}

/** 粒子的逐字段合并：新增的倍率项漏写会让配置回落到默认值，所以集中在这里 */
function mergeParticles(p: Partial<ParticleSettings> | undefined, base: ParticleSettings): ParticleSettings {
  if (!p) return base
  return {
    enabled: p.enabled ?? base.enabled,
    intensity: p.intensity ?? base.intensity,
    size: p.size ?? base.size,
    speed: p.speed ?? base.speed,
    life: p.life ?? base.life,
    spread: p.spread ?? base.spread,
    gravity: p.gravity ?? base.gravity,
    lum: p.lum ?? base.lum
  }
}
/** 把补丁合并到现有设置上；未提供的字段保持不变，undefined 视为未提供 */
export function mergeSettings(base: AppSettings, patch: SettingsPatch): AppSettings {
  const a = patch.appearance
  const g = a?.gradient
  const gl = a?.background
  const pt = a?.particles
  const ef = a?.effects
  const au = patch.audio
  const sy = patch.system
  const ly = patch.lyrics
  const pr = patch.presets
  return {
    version: 1,
    appearance: {
      theme: a?.theme !== undefined ? a.theme : base.appearance.theme,
      shape: a?.shape ?? base.appearance.shape,
      shape2: a?.shape2 ?? base.appearance.shape2,
      shape2Opacity: a?.shape2Opacity ?? base.appearance.shape2Opacity,
      barStyle: a?.barStyle ?? base.appearance.barStyle,
      layoutMode: a?.layoutMode ?? base.appearance.layoutMode,
      mirror: a?.mirror ?? base.appearance.mirror,
      edge: {
        outline: a?.edge?.outline ?? base.appearance.edge.outline,
        hollow: a?.edge?.hollow ?? base.appearance.edge.hollow
      },
      barWidth: a?.barWidth ?? base.appearance.barWidth,
      barGap: a?.barGap ?? base.appearance.barGap,
      barRadius: a?.barRadius ?? base.appearance.barRadius,
      opacity: a?.opacity ?? base.appearance.opacity,
      offsetX: a?.offsetX ?? base.appearance.offsetX,
      offsetY: a?.offsetY ?? base.appearance.offsetY,
      scale: a?.scale ?? base.appearance.scale,
      edgeFade: a?.edgeFade ?? base.appearance.edgeFade,
      gradient: {
        palette: g?.palette ?? base.appearance.gradient.palette,
        // stops 是数组，undefined 才算未提供；逐项过滤掉 undefined 保证类型完整
        stops:
          g?.stops !== undefined
            ? g.stops.filter((s): s is string => typeof s === 'string')
            : base.appearance.gradient.stops,
        edge: g?.edge ?? base.appearance.gradient.edge,
        core: typeof g?.core === 'string' ? g.core : base.appearance.gradient.core,
        hotPalette: g?.hotPalette ?? base.appearance.gradient.hotPalette
      },
      background: {
        mode: gl?.mode ?? base.appearance.background.mode,
        blur: gl?.blur ?? base.appearance.background.blur,
        tint: gl?.tint ?? base.appearance.background.tint,
        tintOpacity: gl?.tintOpacity ?? base.appearance.background.tintOpacity,
        stage: gl?.stage ?? base.appearance.background.stage,
        stageOpacity: gl?.stageOpacity ?? base.appearance.background.stageOpacity,
        imageOpacity: gl?.imageOpacity ?? base.appearance.background.imageOpacity,
        stageFollowPalette: gl?.stageFollowPalette ?? base.appearance.background.stageFollowPalette,
        customImage: gl?.customImage !== undefined ? gl.customImage : base.appearance.background.customImage
      },
      particles: mergeParticles(pt, base.appearance.particles),
      effects: {
        bloom: ef?.bloom ?? base.appearance.effects.bloom,
        peakHold: ef?.peakHold ?? base.appearance.effects.peakHold,
        spectrumColor: ef?.spectrumColor ?? base.appearance.effects.spectrumColor,
        aura: ef?.aura ?? base.appearance.effects.aura,
        energyFlow: ef?.energyFlow ?? base.appearance.effects.energyFlow,
        waveform: ef?.waveform ?? base.appearance.effects.waveform,
        depthBlur: ef?.depthBlur ?? base.appearance.effects.depthBlur,
        intensity: ef?.intensity ?? base.appearance.effects.intensity,
        adaptive: ef?.adaptive ?? base.appearance.effects.adaptive,
        ripple: ef?.ripple ?? base.appearance.effects.ripple,
        verticalGradient: ef?.verticalGradient ?? base.appearance.effects.verticalGradient,
        bounce: ef?.bounce ?? base.appearance.effects.bounce,
        glow: ef?.glow ?? base.appearance.effects.glow,
        tuning: mergeTuning(ef?.tuning, base.appearance.effects.tuning)
      }
    },
    audio: {
      minFreq: au?.minFreq ?? base.audio.minFreq,
      maxFreq: au?.maxFreq ?? base.audio.maxFreq,
      gainDb: au?.gainDb ?? base.audio.gainDb,
      smoothing: au?.smoothing ?? base.audio.smoothing,
      fftSize: au?.fftSize ?? base.audio.fftSize,
      inputSourceId: au?.inputSourceId !== undefined ? au.inputSourceId : base.audio.inputSourceId
    },
    system: {
      fpsLimit: sy?.fpsLimit ?? base.system.fpsLimit,
      autoLaunch: sy?.autoLaunch ?? base.system.autoLaunch,
      alwaysOnTop: sy?.alwaysOnTop ?? base.system.alwaysOnTop,
      mousePassthrough: sy?.mousePassthrough ?? base.system.mousePassthrough,
      // null 是合法值（表示"不要记忆位置"），所以不能用 ?? 判空
      fillRatio: sy?.fillRatio ?? base.system.fillRatio,
      windowBounds: sy?.windowBounds !== undefined ? sy.windowBounds : base.system.windowBounds,
      locked: sy?.locked ?? base.system.locked,
      autoDegrade: sy?.autoDegrade ?? base.system.autoDegrade,
      settingsOpacity: sy?.settingsOpacity ?? base.system.settingsOpacity,
      // null 表示主屏，是合法值，不能用 ?? 判空
      displayId: sy?.displayId !== undefined ? sy.displayId : base.system.displayId
    },
    lyrics: {
      enabled: ly?.enabled ?? base.lyrics.enabled,
      fontSize: ly?.fontSize ?? base.lyrics.fontSize,
      position: ly?.position ?? base.lyrics.position,
      offsetMs: ly?.offsetMs ?? base.lyrics.offsetMs,
      showTranslation: ly?.showTranslation ?? base.lyrics.showTranslation,
      showTitle: ly?.showTitle ?? base.lyrics.showTitle,
      titleFontSize: ly?.titleFontSize ?? base.lyrics.titleFontSize,
      titleGap: ly?.titleGap ?? base.lyrics.titleGap,
      align: ly?.align ?? base.lyrics.align,
      color: ly?.color ?? base.lyrics.color,
      glow: ly?.glow ?? base.lyrics.glow,
      multiLine: ly?.multiLine ?? base.lyrics.multiLine,
      contextLines: ly?.contextLines ?? base.lyrics.contextLines,
      lineGap: ly?.lineGap ?? base.lyrics.lineGap,
      contextFade: ly?.contextFade ?? base.lyrics.contextFade,
      karaoke: ly?.karaoke ?? base.lyrics.karaoke,
      karaokeColor: ly?.karaokeColor ?? base.lyrics.karaokeColor,
      fontWeight: ly?.fontWeight ?? base.lyrics.fontWeight,
      fontFamily: ly?.fontFamily ?? base.lyrics.fontFamily,
      letterSpacing: ly?.letterSpacing ?? base.lyrics.letterSpacing,
      activeScale: ly?.activeScale ?? base.lyrics.activeScale,
      contextScale: ly?.contextScale ?? base.lyrics.contextScale,
      glowBlur: ly?.glowBlur ?? base.lyrics.glowBlur,
      strokeWidth: ly?.strokeWidth ?? base.lyrics.strokeWidth,
      strokeColor: ly?.strokeColor ?? base.lyrics.strokeColor,
      fadeInMs: ly?.fadeInMs ?? base.lyrics.fadeInMs,
      dissolve: ly?.dissolve ?? base.lyrics.dissolve,
      plateColor: ly?.plateColor ?? base.lyrics.plateColor,
      plateRadius: ly?.plateRadius ?? base.lyrics.plateRadius,
      breathe: ly?.breathe ?? base.lyrics.breathe,
      colorDrift: ly?.colorDrift ?? base.lyrics.colorDrift,
      online: ly?.online ?? base.lyrics.online,
      kugouSync: ly?.kugouSync ?? base.lyrics.kugouSync,
      shadow: ly?.shadow ?? base.lyrics.shadow,
      plate: ly?.plate ?? base.lyrics.plate,
      glowColor: ly?.glowColor ?? base.lyrics.glowColor,
      // 逐项过滤：脏数据（值为 undefined/非字符串）不该污染整个映射
      overrides: sanitizeOverrides(ly?.overrides) ?? base.lyrics.overrides,
      offsetOverrides: sanitizeOffsetOverrides(ly?.offsetOverrides) ?? base.lyrics.offsetOverrides,
      searchDirs: Array.isArray(ly?.searchDirs)
        ? ly.searchDirs.filter((d): d is string => typeof d === 'string')
        : base.lyrics.searchDirs
    },
    presets: {
      list: pr?.list ?? base.presets.list,
      /*
       * 手动改过任何外观项就不再算「正在使用某套预设」：
       * 预设是快照，改完就不再等同于它，标记留着只会误导。
       * 套用预设 / 套用主题的补丁会显式带上 activeId，不受这条影响。
       */
      activeId: pr?.activeId !== undefined ? pr.activeId : a ? null : base.presets.activeId,
      custom: pr?.custom !== undefined ? pr.custom : base.presets.custom
    }
  }
}

/** 过滤掉非字符串值，保证 overrides 始终是干净的 路径映射 */
function sanitizeOverrides(
  input: Record<string, string | undefined> | undefined
): Record<string, string> | undefined {
  if (!input) return undefined
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(input)) {
    if (typeof v === 'string' && v.length > 0) out[k] = v
  }
  return out
}

/** 过滤掉非有限数值，保证每首歌的偏移始终是干净的映射 */
function sanitizeOffsetOverrides(
  input: Record<string, number | undefined> | undefined
): Record<string, number> | undefined {
  if (!input) return undefined
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(input)) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v
  }
  return out
}

/** 深拷贝一份外观。外观是纯数据，JSON 往返最省事也最稳 */
export function cloneAppearance(a: AppearanceSettings): AppearanceSettings {
  return JSON.parse(JSON.stringify(a)) as AppearanceSettings
}

/**
 * 套主题前存下的自定义快照。
 *
 * 抹掉主题标记：否则「不使用主题」会把快照里的主题 id 又带回来，
 * 界面上还是显示套着某个主题。
 */
export function snapshotCustom(a: AppearanceSettings): AppearanceSettings {
  const copy = cloneAppearance(a)
  copy.theme = null
  return copy
}

export function makePresetId(): string {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

/** 新建一条预设：名字去空白并截断，外观深拷贝（之后改当前外观不影响已存的预设） */
export function createPreset(
  name: string,
  appearance: AppearanceSettings,
  id: string = makePresetId()
): PresetEntry {
  const trimmed = name.trim().slice(0, PRESET_LIMITS.nameMax)
  return {
    id,
    name: trimmed.length > 0 ? trimmed : '未命名预设',
    appearance: cloneAppearance(appearance)
  }
}

/** 把一批预设并入现有列表：同 id 覆盖，新 id 追加，超出上限的从尾部丢弃 */
export function mergePresetList(
  current: readonly PresetEntry[],
  incoming: readonly PresetEntry[]
): PresetEntry[] {
  const out = [...current]
  for (const entry of incoming) {
    if (!entry || typeof entry.id !== 'string' || entry.id.length === 0) continue
    const at = out.findIndex(p => p.id === entry.id)
    if (at >= 0) out[at] = entry
    else out.push(entry)
  }
  return out.slice(0, PRESET_LIMITS.listMax)
}

/** 细调参数的合并：缺项回落到上一层的值，保证旧配置文件也能读 */
function mergeTuning(input: Partial<EffectTuning> | undefined, base: EffectTuning): EffectTuning {
  if (!input) return base
  const out = { ...base }
  for (const key of Object.keys(base) as Array<keyof EffectTuning>) {
    const v = input[key]
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = v
  }
  return out
}
