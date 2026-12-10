import type {
  AppearanceSettings,
  BackgroundSettings,
  BarStyle,
  EdgeStyle,
  EffectSettings,
  EffectTuning,
  GradientColors,
  LayoutMode,
  ParticleSettings,
  SpectrumShape,
  ThemeId
} from './settings'
import { DEFAULT_SETTINGS } from './settings'

/**
 * 主题：把「形态 + 配色 + 背景 + 特效」打包成一个整体。
 *
 * 为什么需要这一层：
 *   现有设置是正交的（形态、配色、背景各调各的），组合空间巨大，
 *   但要复刻一张参考图，得手工对齐十几个参数，几乎不可能一次调准。
 *   主题把「已经调好的那一套」固化下来，一键即可还原设计意图。
 *
 * 与「选择形态不再套用默认参数」不冲突：
 *   切形态仍然只改形态；只有用户主动点主题时才会整体覆盖。
 *   主题应用后每一项仍可继续微调，改过的就是自定义。
 */
export interface Theme {
  id: ThemeId
  name: string
  /** 一句话说明这个主题想表达什么 */
  note: string
  appearance: {
    shape: SpectrumShape
    barStyle: BarStyle
    layoutMode: LayoutMode
    mirror: boolean
    barWidth: number
    barGap: number
    barRadius: number
    edgeFade: number
    scale: number
    edge: EdgeStyle
    gradient: GradientColors
    background: BackgroundSettings
    particles: ParticleSettings
  }
  /**
   * 特效开关与细调。
   *
   * 细调只写**与标准值不同的项**：新增一个细调参数时不需要回头改八套主题，
   * 没写的项由 normalizeEffects 补成标准值。
   */
  effects: Partial<Omit<EffectSettings, 'tuning'>> & { tuning?: Partial<EffectTuning> }
}

/** 把主题里没写的细调项补成标准值，产出可以直接当补丁用的完整特效对象 */
function normalizeEffects(effects: Theme['effects']): Partial<EffectSettings> {
  return {
    ...effects,
    tuning: { ...DEFAULT_SETTINGS.appearance.effects.tuning, ...(effects.tuning ?? {}) }
  }
}

/**
 * 三个主题的取值依据（对照参考图逐项还原）。
 *
 * 1. midnight-glass —— 冷灰底 + 金属流体波浪，中间一条极细的频谱，
 *    蓝→白→品红三色渐变，中心有一团很亮的白光。
 * 2. halo-ring —— 深灰径向底，环形排列，每根柱是发光的细短线，
 *    紫蓝渐变，柱端有光点。
 * 3. silver-line —— 近白灰底，黑细线频谱 + 中心白光，
 *    波峰处叠一条柔和的蓝色能量带，整体像印刷品。
 */
export const THEMES: Theme[] = [
  {
    id: 'midnight-glass',
    name: '午夜玻璃',
    note: '中空玻璃管柱体 + 冷色渐变底，背景有漂浮粒子和呼吸光',
    appearance: {
      shape: 'bars',
      barStyle: 'flat',
      layoutMode: 'center',
      mirror: true,
      barWidth: 2,
      barGap: 7,
      barRadius: 3,
      edgeFade: 0.42,
      scale: 1,
      edge: { outline: true, hollow: true },
      gradient: {
        palette: 'custom',
        stops: ['#22d3ee', '#67e8f9', '#e0f2fe', '#ffffff', '#fbcfe8', '#f472b6'],
        edge: '#ffffff',
        core: '#ffffff',
        hotPalette: 'none'
      },
      background: {
        mode: 'transparent',
        blur: 0,
        tint: '#c9d3dd',
        tintOpacity: 0,
        stage: 'glass',
        stageOpacity: 1,
        stageFollowPalette: false,
        imageOpacity: 1,
        customImage: null
      },
      particles: {
        enabled: false,
        intensity: 0,
        size: 1,
        speed: 1,
        life: 1,
        spread: 1,
        gravity: 1,
        lum: 1
      }
    },
    effects: {
      bloom: true,
      glow: false,
      peakHold: false,
      spectrumColor: true,
      aura: true,
      energyFlow: false,
      waveform: false,
      depthBlur: false,
      adaptive: false,
      ripple: false,
      verticalGradient: true,
      // 玻璃不需要弹跳：柱子应该稳定地立着，回弹会破坏「材质」的感觉
      bounce: false,
      // 特效保持克制：只留辉光和一点基线光晕
      intensity: 0.55,
      tuning: {
        bloomSize: 0.32,
        bloomBright: 1.1,
        peakFall: 1,
        peakHold: 1,
        rippleSize: 1,
        rippleLife: 1,
        rippleCount: 1,
        auraStrength: 1.0,
        auraSize: 0.7,
        bounceStrength: 0.6
      }
    }
  },
  {
    id: 'halo-ring',
    name: '光环',
    note: '深灰径向底，环形短线向外辐射，紫蓝渐变带柱端光点',
    appearance: {
      shape: 'radial',
      barStyle: 'flat',
      layoutMode: 'center',
      mirror: true,
      barWidth: 3,
      barGap: 3,
      barRadius: 2,
      edgeFade: 0,
      scale: 0.92,
      edge: { outline: false, hollow: false },
      gradient: {
        palette: 'custom',
        stops: ['#c4b5fd', '#a5b4fc', '#93c5fd', '#7dd3fc', '#a5f3fc', '#e0f2fe'],
        edge: '#ffffff',
        core: '#dbeafe',
        hotPalette: 'none'
      },
      background: {
        mode: 'transparent',
        blur: 0,
        tint: '#2b3440',
        tintOpacity: 0,
        stage: 'cobalt',
        stageOpacity: 1,
        stageFollowPalette: false,
        imageOpacity: 1,
        customImage: null
      },
      particles: {
        enabled: false,
        intensity: 0,
        size: 1,
        speed: 1,
        life: 1,
        spread: 1,
        gravity: 1,
        lum: 1
      }
    },
    effects: {
      bloom: true,
      glow: true,
      peakHold: true,
      spectrumColor: true,
      aura: true,
      energyFlow: false,
      waveform: false,
      depthBlur: false,
      adaptive: false,
      ripple: false,
      verticalGradient: false,
      bounce: true,
      intensity: 0.9,
      tuning: {
        bloomSize: 1.1,
        bloomBright: 1.4,
        peakFall: 1.6,
        peakHold: 0.5,
        rippleSize: 1,
        rippleLife: 1,
        rippleCount: 1,
        auraStrength: 0.9,
        auraSize: 0.5,
        bounceStrength: 0.5
      }
    }
  },
  {
    id: 'silver-line',
    name: '银线',
    note: '近白灰底，黑细线频谱，中心白光与蓝色能量带，印刷质感',
    appearance: {
      shape: 'bars',
      barStyle: 'flat',
      layoutMode: 'center',
      mirror: true,
      barWidth: 2,
      barGap: 11,
      barRadius: 1,
      edgeFade: 0.3,
      scale: 1,
      edge: { outline: false, hollow: false },
      gradient: {
        palette: 'custom',
        // 全部同色：参考图的细线是统一深灰，不是按频率渐变
        stops: ['#3a3a3e', '#3a3a3e', '#3a3a3e', '#3a3a3e', '#3a3a3e', '#3a3a3e'],
        edge: '#3f3f46',
        core: '#93c5fd',
        hotPalette: 'none'
      },
      background: {
        mode: 'transparent',
        blur: 0,
        tint: '#e8e8e6',
        tintOpacity: 0,
        stage: 'paper',
        stageOpacity: 1,
        stageFollowPalette: false,
        imageOpacity: 1,
        customImage: null
      },
      particles: {
        enabled: false,
        intensity: 0,
        size: 1,
        speed: 1,
        life: 1,
        spread: 1,
        gravity: 1,
        lum: 1
      }
    },
    effects: {
      bloom: true,
      glow: false,
      peakHold: false,
      spectrumColor: true,
      aura: true,
      energyFlow: false,
      waveform: false,
      depthBlur: false,
      adaptive: false,
      ripple: false,
      verticalGradient: false,
      bounce: true,
      intensity: 0.75,
      tuning: {
        bloomSize: 0.5,
        bloomBright: 1.2,
        peakFall: 1,
        peakHold: 1,
        rippleSize: 1,
        rippleLife: 1,
        rippleCount: 1,
        auraStrength: 1.8,
        auraSize: 0.45,
        bounceStrength: 0.4
      }
    }
  },
  {
    id: 'nebula',
    name: '星云',
    note: '深空紫蓝云团，频谱从左到右由青转粉，空中飘着星点',
    appearance: {
      shape: 'bars',
      barStyle: 'flat',
      layoutMode: 'center',
      mirror: true,
      barWidth: 2,
      barGap: 3,
      barRadius: 1,
      edgeFade: 0.3,
      scale: 1,
      edge: { outline: false, hollow: false },
      gradient: {
        palette: 'custom',
        stops: ['#22d3ee', '#38bdf8', '#818cf8', '#c084fc', '#f472b6', '#fb7185'],
        edge: '#e0e7ff',
        core: '#ffffff',
        hotPalette: 'none'
      },
      background: {
        mode: 'transparent',
        blur: 0,
        tint: '#0d0a24',
        tintOpacity: 0,
        stage: 'nebula',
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
      }
    },
    effects: {
      bloom: true,
      glow: true,
      peakHold: false,
      spectrumColor: true,
      aura: true,
      energyFlow: false,
      waveform: false,
      depthBlur: false,
      adaptive: false,
      ripple: false,
      verticalGradient: true,
      bounce: true,
      intensity: 0.8,
      tuning: {
        bloomSize: 0.7,
        bloomBright: 1.5,
        peakFall: 1,
        peakHold: 1,
        rippleSize: 1,
        rippleLife: 1,
        rippleCount: 1,
        auraStrength: 1.3,
        auraSize: 0.85,
        bounceStrength: 0.6
      }
    }
  },
  {
    id: 'night-tower',
    name: '暗夜光柱',
    note: '黑底上从发光地面长出的圆角柱体，青紫渐变，底部一片蓝光',
    appearance: {
      shape: 'bars',
      barStyle: 'flat',
      layoutMode: 'bottom',
      mirror: false,
      barWidth: 9,
      barGap: 5,
      barRadius: 5,
      edgeFade: 0.26,
      scale: 1,
      edge: { outline: false, hollow: false },
      gradient: {
        palette: 'custom',
        stops: ['#22d3ee', '#38bdf8', '#60a5fa', '#a78bfa', '#c084fc', '#e879f9'],
        edge: '#7dd3fc',
        core: '#67e8f9',
        hotPalette: 'none'
      },
      background: {
        mode: 'transparent',
        blur: 0,
        tint: '#02040a',
        tintOpacity: 0,
        stage: 'grid',
        stageOpacity: 1,
        stageFollowPalette: false,
        imageOpacity: 1,
        customImage: null
      },
      particles: {
        enabled: false,
        intensity: 0,
        size: 1,
        speed: 1,
        life: 1,
        spread: 1,
        gravity: 1,
        lum: 1
      }
    },
    effects: {
      bloom: true,
      glow: true,
      peakHold: true,
      spectrumColor: true,
      aura: true,
      energyFlow: false,
      waveform: false,
      depthBlur: false,
      adaptive: false,
      ripple: false,
      verticalGradient: true,
      bounce: true,
      intensity: 0.95,
      tuning: {
        bloomSize: 1.2,
        bloomBright: 2.0,
        peakFall: 1.4,
        peakHold: 0.6,
        rippleSize: 1,
        rippleLife: 1,
        rippleCount: 1,
        auraStrength: 2.2,
        auraSize: 0.5,
        bounceStrength: 0.5
      }
    }
  },
  {
    id: 'dot-ring',
    name: '粒子环',
    note: '环形排列的发光点阵，中心一道细细的波形',
    appearance: {
      shape: 'dots',
      barStyle: 'flat',
      layoutMode: 'center',
      mirror: true,
      barWidth: 3,
      barGap: 5,
      barRadius: 2,
      edgeFade: 0,
      scale: 0.95,
      edge: { outline: false, hollow: false },
      gradient: {
        palette: 'custom',
        stops: ['#22d3ee', '#38bdf8', '#60a5fa', '#818cf8', '#a78bfa', '#c084fc'],
        edge: '#a5f3fc',
        core: '#67e8f9',
        hotPalette: 'none'
      },
      background: {
        mode: 'transparent',
        blur: 0,
        tint: '#08304a',
        tintOpacity: 0,
        stage: 'cobalt',
        stageOpacity: 1,
        stageFollowPalette: false,
        imageOpacity: 1,
        customImage: null
      },
      particles: {
        enabled: true,
        intensity: 0.25,
        size: 1,
        speed: 1,
        life: 1,
        spread: 1,
        gravity: 1,
        lum: 1
      }
    },
    effects: {
      bloom: true,
      glow: true,
      peakHold: false,
      spectrumColor: true,
      aura: true,
      energyFlow: false,
      waveform: false,
      depthBlur: false,
      adaptive: false,
      ripple: false,
      verticalGradient: false,
      bounce: false,
      intensity: 0.85,
      tuning: {
        bloomSize: 1.4,
        bloomBright: 1.8,
        peakFall: 1,
        peakHold: 1,
        rippleSize: 1,
        rippleLife: 1,
        rippleCount: 1,
        auraStrength: 1.1,
        auraSize: 0.55,
        bounceStrength: 1
      }
    }
  },
  {
    id: 'ink-paper',
    name: '纸墨',
    note: '暖米色纸面上的深色频谱，中段透出橙与蓝的层次',
    appearance: {
      shape: 'bars',
      barStyle: 'flat',
      layoutMode: 'center',
      mirror: true,
      barWidth: 5,
      barGap: 6,
      barRadius: 2,
      edgeFade: 0.22,
      scale: 1,
      edge: { outline: false, hollow: false },
      gradient: {
        palette: 'custom',
        // 深灰打底，中段插入橙与蓝：参考图里那几根彩色柱就是这么来的
        stops: ['#3f3a35', '#4a443d', '#f97316', '#fb923c', '#60a5fa', '#93c5fd'],
        edge: '#2f2b26',
        core: '#f8fafc',
        hotPalette: 'none'
      },
      background: {
        mode: 'transparent',
        blur: 0,
        tint: '#efe7d8',
        tintOpacity: 0,
        stage: 'inkpaper',
        stageOpacity: 1,
        stageFollowPalette: false,
        imageOpacity: 1,
        customImage: null
      },
      particles: {
        enabled: false,
        intensity: 0,
        size: 1,
        speed: 1,
        life: 1,
        spread: 1,
        gravity: 1,
        lum: 1
      }
    },
    effects: {
      bloom: false,
      glow: false,
      peakHold: false,
      spectrumColor: true,
      aura: false,
      energyFlow: false,
      waveform: false,
      depthBlur: false,
      adaptive: false,
      ripple: false,
      verticalGradient: true,
      bounce: true,
      intensity: 0.6,
      tuning: {
        bloomSize: 1,
        bloomBright: 1,
        peakFall: 1,
        peakHold: 1,
        rippleSize: 1,
        rippleLife: 1,
        rippleCount: 1,
        auraStrength: 1,
        auraSize: 1,
        bounceStrength: 0.4
      }
    }
  },
  {
    id: 'neon-grid',
    name: '荧光网格',
    note: '近黑网格底，中央一团青蓝辉光，细密的对称频谱',
    appearance: {
      shape: 'bars',
      barStyle: 'flat',
      layoutMode: 'center',
      mirror: true,
      barWidth: 2,
      barGap: 2,
      barRadius: 1,
      edgeFade: 0.45,
      scale: 1,
      edge: { outline: false, hollow: false },
      gradient: {
        palette: 'custom',
        stops: ['#0ea5e9', '#22d3ee', '#67e8f9', '#a5f3fc', '#67e8f9', '#0ea5e9'],
        edge: '#7dd3fc',
        core: '#e0f7ff',
        hotPalette: 'none'
      },
      background: {
        mode: 'transparent',
        blur: 0,
        tint: '#03070c',
        tintOpacity: 0,
        stage: 'grid',
        stageOpacity: 1,
        stageFollowPalette: false,
        imageOpacity: 1,
        customImage: null
      },
      particles: {
        enabled: true,
        intensity: 0.2,
        size: 1,
        speed: 1,
        life: 1,
        spread: 1,
        gravity: 1,
        lum: 1
      }
    },
    effects: {
      bloom: true,
      glow: true,
      peakHold: false,
      spectrumColor: true,
      aura: true,
      energyFlow: false,
      waveform: false,
      depthBlur: false,
      adaptive: false,
      ripple: false,
      verticalGradient: true,
      bounce: true,
      intensity: 0.9,
      tuning: {
        bloomSize: 0.9,
        bloomBright: 1.8,
        peakFall: 1,
        peakHold: 1,
        rippleSize: 1,
        rippleLife: 1,
        rippleCount: 1,
        auraStrength: 1.6,
        auraSize: 0.45,
        bounceStrength: 0.5
      }
    }
  },
  {
    id: 'led-matrix',
    name: '点阵屏',
    note: '近黑底上一排 LED 电平表，绿到琥珀逐格点亮，像老式音响的显示面板',
    appearance: {
      shape: 'tiles',
      barStyle: 'flat',
      layoutMode: 'center',
      mirror: true,
      barWidth: 5,
      barGap: 4,
      barRadius: 1,
      edgeFade: 0.3,
      scale: 1,
      edge: { outline: false, hollow: false },
      gradient: {
        palette: 'custom',
        stops: ['#22c55e', '#4ade80', '#a3e635', '#facc15', '#fb923c'],
        edge: '#4ade80',
        core: '#bbf7d0',
        hotPalette: 'none'
      },
      background: {
        mode: 'transparent',
        blur: 0,
        tint: '#020a06',
        tintOpacity: 0,
        stage: 'mono',
        stageOpacity: 1,
        stageFollowPalette: false,
        imageOpacity: 1,
        customImage: null
      },
      particles: {
        enabled: false,
        intensity: 0,
        size: 1,
        speed: 1,
        life: 1,
        spread: 1,
        gravity: 1,
        lum: 1
      }
    },
    effects: {
      // 电平表要「干净」：辉光会把格子糊成一片，反而看不出逐格点亮
      bloom: false,
      glow: false,
      peakHold: false,
      spectrumColor: true,
      aura: false,
      energyFlow: false,
      waveform: false,
      depthBlur: false,
      adaptive: false,
      ripple: false,
      verticalGradient: false,
      // 格子是硬边，回弹会让整列抖得看不清
      bounce: false,
      intensity: 0.85,
      tuning: {
        bloomSize: 1,
        bloomBright: 1,
        peakFall: 1,
        peakHold: 1,
        rippleSize: 1,
        rippleLife: 1,
        rippleCount: 1,
        auraStrength: 1,
        auraSize: 1,
        bounceStrength: 1
      }
    }
  },
  {
    id: 'ripple-pond',
    name: '涟漪池',
    note: '深水蓝底上每个频段荡开几圈同心圆，低频的圈大、高频的圈小',
    appearance: {
      shape: 'ripples',
      barStyle: 'flat',
      layoutMode: 'center',
      mirror: true,
      barWidth: 3,
      barGap: 6,
      barRadius: 2,
      edgeFade: 0.35,
      scale: 1,
      edge: { outline: false, hollow: false },
      gradient: {
        palette: 'custom',
        stops: ['#38bdf8', '#818cf8', '#a78bfa', '#f472b6', '#fb7185'],
        edge: '#7dd3fc',
        core: '#e0f2fe',
        hotPalette: 'none'
      },
      background: {
        mode: 'transparent',
        blur: 0,
        tint: '#04101c',
        tintOpacity: 0,
        stage: 'deep',
        stageOpacity: 1,
        stageFollowPalette: false,
        imageOpacity: 1,
        customImage: null
      },
      particles: {
        enabled: true,
        intensity: 0.25,
        size: 1,
        speed: 0.7,
        life: 1.2,
        spread: 1,
        gravity: 0.6,
        lum: 1
      }
    },
    effects: {
      bloom: true,
      glow: true,
      peakHold: false,
      spectrumColor: true,
      aura: true,
      energyFlow: false,
      waveform: false,
      depthBlur: true,
      adaptive: true,
      ripple: false,
      verticalGradient: false,
      bounce: true,
      intensity: 0.8,
      tuning: {
        bloomSize: 0.8,
        bloomBright: 1.4,
        peakFall: 1,
        peakHold: 1,
        rippleSize: 1,
        rippleLife: 1,
        rippleCount: 1,
        auraStrength: 1.3,
        auraSize: 0.6,
        bounceStrength: 0.7
      }
    }
  }
]

export function themeById(id: ThemeId): Theme | undefined {
  return THEMES.find(t => t.id === id)
}

/**
 * 把主题摊平成设置补丁。
 *
 * 只覆盖 appearance 与 effects，不动 audio/system/lyrics ——
 * 那些属于「用户环境」，换主题不该牵连（比如音源、窗口位置）。
 */
export function themeAppearance(id: ThemeId | null): Partial<AppearanceSettings> | undefined {
  if (!id) return undefined
  const theme = themeById(id)
  return theme ? { ...theme.appearance } : undefined
}

export function themeEffects(id: ThemeId | null): Partial<EffectSettings> | undefined {
  if (!id) return undefined
  const theme = themeById(id)
  return theme ? normalizeEffects(theme.effects) : undefined
}

export function themePatch(id: ThemeId): {
  appearance?: Partial<AppearanceSettings>
  effects?: Partial<EffectSettings>
} {
  const theme = themeById(id)
  if (!theme) return {}
  return {
    appearance: { ...theme.appearance },
    effects: normalizeEffects(theme.effects)
  }
}
