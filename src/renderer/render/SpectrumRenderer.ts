import type { AppearanceSettings, BarStyle, GradientColors, SpectrumShape } from '../../shared/settings'
import { gradientEnds, mixStops, PALETTES } from '../../shared/settings'
import {
  hasBaseline,
  hasColumns,
  isPolar,
  supportsInnerFlow,
  supportsPeakHold
} from '../../shared/shapeCapability'
import { Effects, spectrumColorAt, withAlpha } from './Effects'
import { Gradient } from './Gradient'
import { ringAngle, ringGeometry, spiralAngle, spiralRadius } from './geometry'
import { Layout } from './Layout'
import { ParticleField } from './ParticleField'
import { PeakHold } from './PeakHold'
import { budgetFor, type QualityLevel } from './quality'
import { StageBackgroundPainter } from './StageBackground'
import { paintBeads } from './shapes/beads'
import { paintBlocks } from './shapes/blocks'
import { paintCloud } from './shapes/cloud'
import { paintDots } from './shapes/dots'
import { paintFork } from './shapes/fork'
import { paintLine } from './shapes/line'
import { paintRadial } from './shapes/radial'
import { paintRidge } from './shapes/ridge'
import type { ShapeContext, ShapePainters } from './shapes/ShapeContext'
import { paintSpiral } from './shapes/spiral'
import { paintSpokes } from './shapes/spokes'
import { paintStereo } from './shapes/stereo'

const TAU = 6.283185307179586

/** 已抽取的形态绘制器；新增形态优先加这里，避免主文件继续膨胀 */
const SHAPE_PAINTERS: ShapePainters = {
  dots: paintDots,
  line: paintLine,
  blocks: paintBlocks,
  stereo: paintStereo,
  radial: paintRadial,
  spiral: paintSpiral,
  ridge: paintRidge,
  fork: paintFork,
  cloud: paintCloud,
  beads: paintBeads,
  spokes: paintSpokes
}

/** 方格形态里单个格子的高度 */

/**
 * 渲染层：只读 0..1 的柱高数组画一帧。
 * 每根柱是跨中线的一个圆角矩形（上下对称），颜色由全局渐变按 x 位置决定，
 * 两端的柱同时做高度衰减与透明度淡出。
 *
 * 绘制顺序（由后到前）：
 *   背景光晕 → 柱体 → 能量流光 → 辉光 → 峰值亮块 → 声波曲线 → 粒子 → 景深
 */
export class SpectrumRenderer {
  readonly layout = new Layout()
  readonly particles = new ParticleField()
  private readonly gradient = new Gradient()
  private readonly effects = new Effects()
  private readonly peak = new PeakHold()
  private readonly ctx: CanvasRenderingContext2D
  private appearance: AppearanceSettings | null = null
  private cssWidth = 0
  /** 当前 DPR：每帧重置坐标系要用 */
  private sizeDpr = 1
  private cssHeight = 0
  /** 粒子开关；默认开启 */
  showParticles = true
  /** 画质档位：0 完整 / 1 均衡 / 2 精简，由掉帧检测驱动 */
  private quality: QualityLevel = 0
  /** 当前情绪插值档位（0..1，步进 0.05）；null 表示未启用情绪配色 */
  private moodSteps: number | null = null
  /** 运行期生效的配色（含情绪插值结果），colorAt 与 ends 都读它 */
  private activeColors: GradientColors | null = null
  /** 当前情绪值，供粒子配色与频率分段使用 */
  private lastMood = 0
  /** 粒子颜色对象：复用同一个实例，避免每帧新建（60 次/秒的垃圾） */
  /** 形态切换时间戳，用于交叉过渡 */
  private shapeSwitchAt = 0
  /** 过渡时长（毫秒） */
  private readonly SHAPE_FADE_MS = 220

  /** 当前壁纸路径，用来判断要不要重新取图 */
  private customImagePath: string | null = null

  /** 舞台背景（缓存的离屏画布） */
  private readonly stageBg = new StageBackgroundPainter()

  private readonly particleColors = {
    bass: '#ff6b3d',
    mid: '#ffb03a',
    treble: '#eaffff',
    ambient: '#8899aa',
    burst: '#ffffff'
  }
  /** 是否上下对称；由 layoutMode 与 mirror 共同决定 */
  private mirrored = true
  /** 用户设置的粒子预算（不含画质削减） */
  private particleBudget = { rate: 0.7, max: 480 }
  /** 粒子的形态倍率，来自用户设置 */
  private particleMul = { size: 1, speed: 1, life: 1, spread: 1, gravity: 1, lum: 1 }
  /** 当前生效的渲染预算 */
  private budget = budgetFor(0)
  /**
   * 背景是否完全透明。项目已固定为透明：
   * 光晕和景深压暗都会盖住桌面壁纸，必须跳过全画布填充。
   */
  private readonly transparentBackground = true

  /** 每根柱的半高缓存，供粒子与峰值复用，避免每帧新建数组 */
  private halfs = new Float32Array(0)
  /** 环形/螺旋形态的粒子发射点与方向 */
  private emitX = new Float32Array(0)
  private emitY = new Float32Array(0)
  private emitDX = new Float32Array(0)
  private emitDY = new Float32Array(0)
  /** 弹簧动画的当前位移，配合速度产生回弹超调 */
  private springPos = new Float32Array(0)
  private springVel = new Float32Array(0)
  /** 随机冲击波的计时器 */
  private shockTimer = 0
  private nextShock = 1.8

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) throw new Error('无法创建 Canvas 2D 上下文')
    this.ctx = ctx
  }

  /** 当前存活粒子数，用于内存与性能观测 */
  get particleCount(): number {
    return this.particles.count
  }

  /** 各类粒子存活数，供调试日志验证分频段是否生效 */
  get particleKinds(): { ambient: number; bass: number; mid: number; treble: number; burst: number } {
    return this.particles.kindCounts()
  }

  get barCount(): number {
    return this.layout.count
  }

  applyAppearance(appearance: AppearanceSettings): void {
    /*
     * 形态切换的过渡。
     *
     * 直接换 shape 会让柱体和特效在一帧内整体跳变，观感很突兀。
     * 这里记下切换时刻，render() 里按时间做一个"淡出→淡入"的交叉过渡：
     * 前 40% 时间旧形态淡出，后 60% 新形态淡入。
     * 只在 shape 真的变了时触发，改颜色/滑块不会重播动画。
     */
    if (this.appearance && appearance.shape !== this.appearance.shape) {
      this.shapeSwitchAt = performance.now()
    }
    this.appearance = appearance
    // 整体透明度走 CSS 合成层，而不是在每次绘制前乘 globalAlpha：
    // 绘制过程中大量地方会直接给 globalAlpha 赋值，乘法会被覆盖掉；
    // 交给合成层则是一次性的、均匀的，也不影响 clearRect 之外的逻辑。
    this.canvas.style.opacity = String(appearance.opacity)
    // 强度映射到发射率与存活上限；关闭时直接停发
    const p = appearance.particles
    this.showParticles = p.enabled
    this.particleBudget = { rate: 0.15 + p.intensity * 1.1, max: Math.round(160 + p.intensity * 640) }
    this.particleMul = {
      size: p.size,
      speed: p.speed,
      life: p.life,
      spread: p.spread,
      gravity: p.gravity,
      lum: p.lum
    }
    // 画质档位会再削一次粒子预算，所以统一走 applyBudget
    this.applyBudget()
    // 壁纸路径变化时重新取图；空值表示清除
    const wanted = appearance.background.customImage
    if (wanted !== this.customImagePath) {
      this.customImagePath = wanted
      if (!wanted) this.stageBg.setCustomImage(null)
      else void window.spectrum.wallpaper.load(wanted).then(url => this.stageBg.setCustomImage(url))
    }
    this.relayout()
  }

  /**
   * 设置画质档位（0 完整 / 1 均衡 / 2 精简）。
   * 掉帧时由 Engine 调用，只削减"画多少"，不改形态与配色。
   */
  setQuality(level: QualityLevel): void {
    if (this.quality === level) return
    this.quality = level
    this.applyBudget()
  }

  /** 把"用户设置"与"画质档位"合成的预算落到实际参数上 */
  private applyBudget(): void {
    const budget = budgetFor(this.quality)
    const base = this.particleBudget
    // 形态倍率来自用户设置，和画质无关；
    // 否则掉帧时用户调好的「大而慢」会突然变小变快
    const mul = this.particleMul
    this.particles.setConfig({
      rate: base.rate * budget.particleScale,
      max: Math.max(40, Math.round(base.max * budget.particleScale)),
      sizeMul: mul.size,
      speedMul: mul.speed,
      lifeMul: mul.life,
      spreadMul: mul.spread,
      gravityMul: mul.gravity,
      lumMul: mul.lum
    })
    this.budget = budget
  }

  /**
   * 按情绪值把渐变切到"高能配色"。
   *
   * 合成后的色标会写回一份运行期副本，gradientEnds / colorAt 都读它，
   * 保证光晕、粒子、冲击波的颜色和柱体一致。
   * mood 量化到 0.05，只有跨档才重建，避免每帧遍历色标。
   */
  private syncMoodGradient(base: GradientColors, mood: number): void {
    const hot = base.hotPalette
    if (!hot || hot === 'none') {
      if (this.moodSteps !== null) {
        this.moodSteps = null
        // 关掉情绪配色时也要把运行期色标还原，否则柱子会停在上一套颜色
        this.activeColors = base
        this.gradient.rebuild(this.ctx, this.cssWidth, this.appearance?.edgeFade ?? 0.12, base)
      }
      return
    }
    const target = PALETTES.find(p => p.id === hot)
    if (!target) return
    // 0.35 以下完全不混，往上逐渐加强；量化为 20 档
    const raw = Math.min(1, Math.max(0, (mood - 0.35) / 0.65))
    const step = Math.round(raw * 20) / 20
    if (step === this.moodSteps) return
    this.moodSteps = step
    const mixedStops = mixStops(base.stops, target.stops, step)
    // 关键：逐柱上色（colorAt）和光晕/粒子（ends）都读这份运行期色标，
    // 只重建横向渐变的话柱子会保持原配色，看起来像没生效。
    this.activeColors = { ...base, stops: mixedStops }
    this.gradient.rebuild(this.ctx, this.cssWidth, this.appearance?.edgeFade ?? 0.12, this.activeColors)
  }

  /**
   * 从柱高算出三段频段能量，并按配色算出各类粒子的颜色。
   *
   * 频段划分按**柱的序号**而不是绝对频率：柱映射本身就是对数分布的，
   * 序号比例≈感知上的低/中/高，和用户直觉一致。
   */
  private updateParticleBands(levels: Float32Array, n: number): void {
    if (n <= 0) return
    const bassEnd = Math.max(1, Math.floor(n * 0.15))
    const trebleStart = Math.floor(n * 0.75)
    let bass = 0
    let mid = 0
    let treble = 0
    for (let i = 0; i < bassEnd; i++) bass += levels[i]
    for (let i = bassEnd; i < trebleStart; i++) mid += levels[i]
    for (let i = trebleStart; i < n; i++) treble += levels[i]
    bass /= bassEnd
    mid /= Math.max(1, trebleStart - bassEnd)
    treble /= Math.max(1, n - trebleStart)

    const mood = this.lastMood
    this.particles.setBands(bass, mid, treble, mood)
    this.particles.setCenter(this.cssWidth / 2, this.cssHeight / 2)

    // 颜色与频谱同源：低频取暖端、中频取中段、高频提亮到近白
    const colors = this.activeColors ?? this.appearance?.gradient
    if (colors) {
      const stops = colors.stops
      const last = stops.length - 1
      const bassColor = stops[0] ?? '#ff6b3d'
      const midColor = stops[Math.max(0, Math.round(last * 0.55))] ?? bassColor
      const trebleColor = liftTowardWhite(stops[last] ?? '#eaffff', 0.55 + mood * 0.25)
      // 复用同一个对象：这个方法每帧调用，新建字面量会持续制造垃圾
      const pc = this.particleColors
      pc.bass = bassColor
      pc.mid = midColor
      pc.treble = trebleColor
      pc.ambient = liftTowardWhite(stops[Math.floor(last / 2)] ?? '#8899aa', -0.45)
      pc.burst = '#ffffff'
      this.particles.setColors(pc)
    }
  }

  /** 按 CSS 尺寸与 DPR 重设后备缓冲；用 setTransform 而不是累加 scale */
  resize(width: number, height: number, dpr: number): void {
    this.canvas.width = Math.max(1, Math.round(width * dpr))
    this.canvas.height = Math.max(1, Math.round(height * dpr))
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.sizeDpr = dpr
    this.cssWidth = width
    this.cssHeight = height
    this.relayout()
  }

  /**
   * @param mood 音乐情绪强度 0..1，由处理层的能量检测给出。
   *   嗨的段落特效更猛（辉光更亮、粒子更多、流光更快），
   *   安静的段落自动收敛成平缓的低亮度画面。
   * @param onset 这一帧是否检测到节拍冲击，用于触发涟漪
   */
  render(levels: Float32Array, count: number, dt = 0, mood = 0, onset = false): void {
    const { ctx, layout, effects } = this
    /*
     * 每帧重置坐标系。
     *
     * 下面为了平移会 save/translate/restore；只要有一条提前返回的路径漏掉 restore，
     * 平移就会**逐帧累积**，几十帧后整幅图形被推到画布外，看起来就是"一动就飞出去"。
     * 用 setTransform 从 DPR 基准重来，任何漏掉的 restore 都不会留下后遗症。
     */
    const dpr = this.sizeDpr
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, this.cssWidth, this.cssHeight)

    // 形态切换过渡：短暂压低整体不透明度，形成淡出淡入
    let switchFade = 1
    if (this.shapeSwitchAt > 0) {
      const el = performance.now() - this.shapeSwitchAt
      if (el >= this.SHAPE_FADE_MS) {
        this.shapeSwitchAt = 0
      } else {
        const t = el / this.SHAPE_FADE_MS
        // 前半段淡出到 0.25，后半段回到 1
        switchFade = t < 0.4 ? 1 - (t / 0.4) * 0.75 : 0.25 + ((t - 0.4) / 0.6) * 0.75
      }
    }

    /** 背景呼吸与粒子用的多色串（用 | 分隔） */
    const breatheColors = (): string => {
      const stops = this.activeColors?.stops
      // 兜底也给出三种颜色，避免启动瞬间呼吸和粒子只有单色
      if (!stops || stops.length === 0) return '#2f6bff|#34c4f5|#22e0c0'
      /*
       * 多个颜色而不是一个：
       * 单色呼吸看久了很单调，取首、中、尾三个色相错开，
       * 呼吸时几种颜色交替占上风，画面才有层次。
       * 跳过接近白色的色标，否则在浅底上完全看不见。
       */
      const vivid = stops.filter(s => !/^#(f|e)[0-9a-f]/i.test(s))
      const pool = vivid.length >= 2 ? vivid : stops
      const picks = [pool[0], pool[Math.floor(pool.length / 2)], pool[pool.length - 1]]
      return picks.filter((v, i) => v && picks.indexOf(v) === i).join('|')
    }

    // 舞台背景：画在坐标系平移之前，背景本身不该跟着频谱移动
    const bgStage = this.appearance?.background.stage ?? 'none'
    const bgCfg = this.appearance?.background
    const hasCustom = !!bgCfg?.customImage
    if (bgStage !== 'none' || hasCustom) {
      // 跟随配色时把频谱两端色传给背景，否则用预设固定色
      const follow = bgCfg?.stageFollowPalette === true
      this.stageBg.draw(
        ctx,
        this.cssWidth,
        this.cssHeight,
        bgStage,
        bgCfg?.stageOpacity ?? 0.55,
        mood,
        follow,
        follow ? (this.activeColors?.stops[0] ?? '#3c8cff') : '',
        follow ? (this.activeColors?.stops[this.activeColors.stops.length - 1] ?? '#22e0c0') : '',
        bgCfg?.imageOpacity ?? 1,
        /*
         * 呼吸光晕的颜色要挑「有彩度的」那一端。
         * 亮核色往往是白色，在浅色背景上呼吸会完全看不见；
         * 取渐变中段（通常是主题的主色相）才看得出来。
         */
        breatheColors(),
        dt
      )
    }

    /*
     * 整幅频谱的平移（含粒子与特效），**只位移不改尺寸**。
     * 尺寸由「占屏比例」单独控制 —— 移动时若再缩放，两个功能会互相打架。
     * 平移超出画布的部分会被裁掉，这是位移的必然代价；要装得下就调小占屏比例。
     */
    const off = this.appearance
    // 偏移是像素值；再夹一次，保证任何情况下都不会整块飞出窗口
    const maxShiftX = this.cssWidth * 0.3
    const maxShiftY = this.cssHeight * 0.3
    const shiftX = Math.max(-maxShiftX, Math.min(maxShiftX, off?.offsetX ?? 0))
    const shiftY = Math.max(-maxShiftY, Math.min(maxShiftY, off?.offsetY ?? 0))
    const shifted = shiftX !== 0 || shiftY !== 0
    /*
     * 缩放：围绕画布中心缩放整幅频谱。
     *
     * 与 system.fillRatio 是两件事：
     *   fillRatio 改窗口大小（会重新布局、柱数跟着变）
     *   scale 只放大/缩小图形本身（柱数不变，视觉上更密或更疏）
     * 用 translate→scale→translate 保证围绕中心而不是左上角缩放。
     */
    const scale = Math.max(0.1, off?.scale ?? 1)
    const scaled = Math.abs(scale - 1) > 0.001
    if (shifted || scaled) {
      ctx.save()
      ctx.translate(shiftX, shiftY)
      if (scaled) {
        ctx.translate(this.cssWidth / 2, this.cssHeight / 2)
        ctx.scale(scale, scale)
        ctx.translate(-this.cssWidth / 2, -this.cssHeight / 2)
      }
    }
    // 形态切换过渡叠在平移之上，用 save/restore 保证不影响后续帧
    if (switchFade < 1) {
      ctx.save()
      ctx.globalAlpha = switchFade
    }

    // 情绪驱动配色：mood 越过色阶时重建渐变。
    // 量化到 0.05 一档，既跟得上情绪变化，又不会每帧都重建（重建要走一次全色标遍历）。
    const appearance0 = this.appearance
    if (appearance0 && dt > 0) this.syncMoodGradient(appearance0.gradient, mood)

    const fill = this.gradient.value
    if (!fill) {
      if (switchFade < 1) ctx.restore()
      if (shifted || scaled) ctx.restore()
      return
    }

    const appearance = this.appearance
    const fx = appearance?.effects
    // 细调参数：全部带默认 1，缺项时按标准值渲染
    const tune = appearance?.effects.tuning
    const colors = this.activeColors ?? appearance?.gradient
    // 用户设定的强度是上限，情绪强度在其内部调制：
    // mood=0 时只剩 45% 的基础量（安静段落依然可看但不闹），mood=1 时拉满。
    // 关掉「随音乐情绪调节」后固定按满强度渲染。
    const baseIntensity = fx?.intensity ?? 0
    const intensity = baseIntensity * (fx?.adaptive === false ? 1 : 0.45 + mood * 0.55)
    this.lastMood = mood
    // 贴底布局天然只有上半部分；居中布局才受 mirror 开关影响
    const layoutMode = appearance0?.layoutMode ?? 'center'
    this.mirrored = layoutMode === 'center' && appearance0?.mirror !== false
    const shape = appearance?.shape ?? 'bars'
    // 渐变两端色：光晕、粒子、曲线只要两端，不必逐色标计算
    const ends = colors ? gradientEnds(colors) : { first: '#2f6bff', last: '#22e0c0' }
    const { x, edgeHeight, edgeAlpha, maxHalf, centerY, barWidth, radius } = layout
    const n = Math.min(count, layout.count)
    if (this.halfs.length < n) this.halfs = new Float32Array(n)

    const halfs = this.halfs
    // 整体能量：用于辉光、光晕跟随音乐起伏
    let energy = 0
    for (let i = 0; i < n; i++) {
      const half = levels[i] * maxHalf * edgeHeight[i]
      halfs[i] = half
      const e = levels[i]
      if (e > energy) energy = e
    }

    if (dt > 0) {
      effects.tick(dt)
      if (fx?.peakHold) {
        // 细调：保持时长与下落速度
        this.peak.configure(tune?.peakHold ?? 1, tune?.peakFall ?? 1)
        this.peak.step(halfs, n, dt)
      }

      // 节奏点：检测到 onset 时在柱端点闪一下并扩散一圈
      this.rippleCountLimit = tune?.rippleCount ?? 2
      if (onset && fx?.ripple !== false) {
        const strength = 0.55 + mood * 0.45
        this.emitEndpointWaves(x, halfs, levels, n, barWidth, centerY, strength)
      }

      // 随机补充：并非所有音乐都有清晰鼓点（弦乐、钢琴曲几乎没有瞬态）。
      // 但这是"兜底"，不该抢节奏点的风头 —— 间隔拉长到 4~9 秒，
      // 让主要冲击由鼓点驱动，随机只在长时间没动静时补一下。
      if (fx?.ripple !== false) {
        this.shockTimer += dt
        if (this.shockTimer >= this.nextShock) {
          this.shockTimer = 0
          this.nextShock = 4 + Math.random() * 5
          const strength = 0.35 + Math.random() * 0.4
          this.emitEndpointWaves(x, halfs, levels, n, barWidth, centerY, strength)
        }
      }
      // 弹簧动画：柱高先冲过头再回弹，这是"动感"的来源。
      // 纯指数平滑只会缓缓靠近目标，看起来呆板。
      if (fx?.bounce !== false) this.applySpring(halfs, n, dt, tune?.bounceStrength ?? 1)
    }

    // 背景光晕：底部中央从下往上打光。
    // 透明档必须跳过 —— 它会铺满整个画布，把桌面壁纸糊掉。
    if (fx?.aura && colors && !this.transparentBackground) {
      // 圆形形态的光晕打在圆心，条形形态贴底
      if (isPolar(shape)) {
        effects.drawAura(
          ctx,
          this.cssWidth,
          this.cssHeight,
          ends.last,
          energy,
          intensity,
          {
            x: this.cssWidth / 2,
            y: this.cssHeight / 2
          },
          tune?.auraStrength ?? 1,
          tune?.auraSize ?? 1
        )
      } else {
        effects.drawAura(
          ctx,
          this.cssWidth,
          this.cssHeight,
          ends.last,
          energy,
          intensity,
          undefined,
          tune?.auraStrength ?? 1,
          tune?.auraSize ?? 1
        )
      }
    }

    // 粒子底层：氛围尘埃画在频谱之前，负责空间纵深，不抢主体
    if (this.showParticles && dt > 0) {
      // 这里只发射；物理与绘制在上下两处分层进行
      this.particles.emitAmbient(this.cssWidth, this.cssHeight, dt, Math.random)
    }
    if (this.showParticles) this.particles.drawAmbient(ctx)

    // 频谱主体：按所选形态绘制
    this.drawShape(
      shape,
      halfs,
      n,
      x,
      edgeAlpha,
      levels,
      barWidth,
      radius,
      centerY,
      colors,
      ends,
      fill,
      fx?.spectrumColor === true,
      fx?.verticalGradient !== false,
      intensity,
      this.mirrored,
      appearance0?.barStyle ?? 'flat',
      appearance0?.edge?.hollow === true,
      appearance0?.edge?.outline === true
    )
    ctx.globalAlpha = 1

    const denom = n > 1 ? n - 1 : 1
    const radialShape = isPolar(shape)
    if (radialShape) this.prepareRadialEmitters(shape, levels, n)

    // 特效与形态的兼容性，交给能力表决定，而不是到处写 shape === 'xxx'。
    // 这些开关最初都是按"横向一排柱"的假设写的，接上新几何后
    // 不判断就会把光晕、峰值块、端点光圈画到完全没有对应位置的地方。
    const columnar = hasColumns(shape)

    // 柱内能量流光：需要"柱内"这个概念，只有真正画成竖向柱体时才有意义。
    if (fx?.energyFlow && colors && columnar && supportsInnerFlow(shape) && this.budget.allowEnergyFlow) {
      for (let i = 0; i < n; i++) {
        const half = halfs[i]
        if (half < 4) continue
        const color = fx.spectrumColor ? spectrumColorAt(colors, i / denom, levels[i]) : ends.first
        effects.drawEnergyFlow(
          ctx,
          x[i],
          centerY - half,
          barWidth,
          this.mirrored ? half * 2 : half,
          color,
          i * 0.137,
          intensity * edgeAlpha[i]
        )
      }
    }

    // 柱顶辉光：极坐标类走发射点，横向类走柱顶。
    // 瀑布图没有"端点"这个语义，整体跳过。
    if (fx?.bloom && colors && this.budget.allowBloom) {
      for (let i = 0; i < n; i++) {
        const half = halfs[i]
        if (half < 2) continue
        const color = fx.spectrumColor ? spectrumColorAt(colors, i / denom, levels[i]) : ends.last
        if (isPolar(shape)) {
          effects.drawBloom(
            ctx,
            this.emitX[i],
            this.emitY[i],
            barWidth,
            radius,
            color,
            levels[i],
            intensity,
            tune?.bloomSize ?? 1,
            tune?.bloomBright ?? 1
          )
        } else {
          effects.drawBloom(
            ctx,
            x[i],
            centerY - half,
            barWidth,
            radius,
            color,
            levels[i],
            intensity * edgeAlpha[i],
            tune?.bloomSize ?? 1,
            tune?.bloomBright ?? 1
          )
        }
      }
    }

    // 峰值保持：本质是"柱顶停住的小亮块"，只有真的有一根竖直柱时成立。
    // 山脊/点阵云/分叉/串珠没有柱顶横条的语义，画上去只会是一排错位的白点。
    if (fx?.peakHold && supportsPeakHold(shape) && this.budget.allowDecorative) {
      const peaks = this.peak.values
      for (let i = 0; i < n; i++) {
        const p = peaks[i]
        if (p < 2) continue
        ctx.globalAlpha = 0.9 * edgeAlpha[i]
        ctx.fillStyle = '#ffffff'
        const h = Math.max(2, barWidth * 0.35)
        const top = centerY - p
        ctx.beginPath()
        ctx.roundRect(x[i], top - h / 2, barWidth, h, h / 2)
        ctx.fill()
        if (this.mirrored) {
          ctx.beginPath()
          ctx.roundRect(x[i], centerY + p - h / 2, barWidth, h, h / 2)
          ctx.fill()
        }
      }
      ctx.globalAlpha = 1
    }

    // 声波曲线：需要一条贯通的横向基线。环形/螺旋/放射/网格都没有，
    // 硬画会变成一条横线穿过图形，把构图割开。
    if (fx?.waveform && colors && hasBaseline(shape)) {
      effects.drawWaveform(
        ctx,
        levels,
        n,
        this.cssWidth,
        centerY,
        maxHalf,
        withAlpha(ends.last, 0.9),
        intensity,
        this.mirrored
      )
    }

    // 粒子：三层结构，这里画中上层（频段主粒子 + 节拍爆点）。
    // 氛围尘埃在 drawShape 之前已经画过，所以粒子不是"盖在频谱上的一层"，
    // 而是从频谱背后延伸到前面的空间。
    const particles = this.particles
    if (this.showParticles && dt > 0) {
      this.updateParticleBands(levels, n)
      if (isPolar(shape)) {
        particles.emitRadialBars(this.emitX, this.emitY, this.emitDX, this.emitDY, levels, n, dt, Math.random)
      } else {
        particles.emitBars(x, halfs, n, maxHalf, centerY, barWidth, dt, Math.random, this.mirrored)
      }
      // 节拍重音：只补少量高光爆点，不整体爆炸。
      // 不受「节拍冲击波」开关控制 —— 那是端点光圈的开关，
      // 而爆点属于粒子系统，关掉光圈不该让画面失去重音。
      if (onset) {
        const strength = 0.55 + mood * 0.45
        particles.emitBurst(x, halfs, n, maxHalf, centerY, barWidth, Math.random, strength)
      }
      particles.step(dt)
    }
    if (this.showParticles) particles.drawMain(ctx)

    // 景深：边缘压暗，突出中间主体。
    // 透明档跳过：它是全画布的半透明遮罩，会盖住壁纸。
    if (fx?.depthBlur && !this.transparentBackground && this.budget.allowDepth) {
      effects.applyDepth(ctx, this.cssWidth, this.cssHeight, intensity)
    }

    // 居中亮核：参考图的核心特征，让柱体像是从一条发光的线里长出来。
    // 不受透明背景限制 —— 它画的是频谱自身的基线，不是全画布遮罩。
    if (fx?.aura && colors) {
      effects.drawCoreGlow(
        ctx,
        this.cssWidth,
        this.cssHeight,
        centerY,
        // 主题可以单独指定亮核色（深色柱体时需要亮的基线）
        colors?.core || ends.last,
        energy,
        intensity,
        tune?.auraSize ?? 1,
        isPolar(shape),
        // 浅色舞台背景要换混合模式，否则亮核会烧成白色
        bgStage === 'glass' || bgStage === 'paper' || bgStage === 'mono'
      )
    }

    // 端点冲击波：贴着柱端爆开的局部光圈，画在柱体之上
    // 端点冲击波靠柱端坐标生成，只有横向柱类才有这个位置；
    // 极坐标/山脊/网格上画出来会是一圈圈飘在空中的圆环。
    if (
      fx?.ripple &&
      colors &&
      this.budget.allowDecorative &&
      hasColumns(shape) &&
      !radialShape &&
      shape !== 'ridge'
    ) {
      effects.drawEndpointWaves(ctx, ends.last, intensity, tune?.rippleLife ?? 1, tune?.rippleSize ?? 1)
    }

    if (switchFade < 1) ctx.restore()
    if (shifted || scaled) ctx.restore()
  }

  /**
   * 按形态绘制频谱主体。
   * 所有形态共用同一份柱高数据，只是"每帧画什么"不同 ——
   * 这样切换形态不影响音频分析，纯渲染层变化。
   */
  /**
   * 柱体轮廓路径。
   *
   * 只负责"轮廓长什么样"，填充/描边/渐变由调用方决定，
   * 这样四种轮廓变体可以共用同一套光照与发光逻辑。
   */
  private barPath(
    ctx: CanvasRenderingContext2D,
    bx: number,
    topY: number,
    w: number,
    h: number,
    r: number,
    style: BarStyle
  ): void {
    const bottom = topY + h
    ctx.beginPath()
    switch (style) {
      case 'blade': {
        // 刀刃：上下两端收窄到 34%，中段最宽，用二次曲线做腰线
        const waist = 0.34
        const midY = topY + h * 0.5
        ctx.moveTo(bx + w * waist, topY)
        ctx.quadraticCurveTo(bx + w * 0.5, midY, bx + w * waist, bottom)
        ctx.lineTo(bx + w * (1 - waist), bottom)
        ctx.quadraticCurveTo(bx + w * 0.5, midY, bx + w * (1 - waist), topY)
        ctx.closePath()
        break
      }
      case 'trapezoid': {
        // 梯形：底宽顶窄。收窄量按柱宽比例，细柱也不会缩成一条线
        const inset = Math.min(w * 0.3, w / 2 - 0.5)
        ctx.moveTo(bx + inset, topY)
        ctx.lineTo(bx + w - inset, topY)
        ctx.lineTo(bx + w, bottom)
        ctx.lineTo(bx, bottom)
        ctx.closePath()
        break
      }
      default:
        // flat 与 segmented：外轮廓都是矩形（segmented 在下面按节拆开画）
        if (r > 0.5) ctx.roundRect(bx, topY, w, h, r)
        else ctx.rect(bx, topY, w, h)
        break
    }
  }

  /**
   * 分段柱：把整根柱按高度切成若干小段，段间留细缝。
   * 点亮的段数由柱高决定，因此"能量越高亮得越多"是天然结果，不需要额外计数。
   */
  private drawSegmentedBar(
    ctx: CanvasRenderingContext2D,
    bx: number,
    topY: number,
    w: number,
    h: number,
    color: string | CanvasGradient
  ): void {
    // 每节高度约等于柱宽的 1.4 倍，至少 2 节
    const segH = Math.max(2, w * 1.4)
    const segs = Math.max(2, Math.round(h / segH))
    const gap = Math.max(0.8, segH * 0.22)
    const unit = (h - gap * (segs - 1)) / segs
    if (unit <= 0.5) return
    ctx.fillStyle = color
    for (let s = 0; s < segs; s++) {
      const y = topY + s * (unit + gap)
      ctx.beginPath()
      ctx.roundRect(bx, y, w, unit, Math.min(unit / 2, w / 2))
      ctx.fill()
    }
  }

  /**
   * 山脊：把每个频段的顶端连成一条闭合轮廓。
   * 实心时填充整个下方剪影，镂空时只描边 —— 复用通用 edge.hollow 开关。
   */

  /** 分叉：柱端张开两个叉角，音量越大张开越开 */

  /**
   * 点阵云：每个频段散成一团离散小点。
   *
   * 关键：点位用"频段序号 + 槽位"的确定性哈希，不能每帧取随机数 ——
   * 否则整团点会逐帧乱跳，看起来像噪点。
   */

  /** 串珠：每个频段一颗珠子，能量决定半径；珠子之间用细线串起来 */

  /** 已抽取的形态绘制器表；新增形态优先加在这里 */

  private drawShape(
    shape: SpectrumShape,
    halfs: Float32Array,
    n: number,
    x: Float32Array,
    edgeAlpha: Float32Array,
    levels: Float32Array,
    barWidth: number,
    radius: number,
    centerY: number,
    colors: GradientColors | undefined,
    ends: { first: string; last: string },
    fallback: CanvasGradient,
    useSpectrumColor: boolean,
    verticalGradient: boolean,
    intensity: number,
    /** 是否上下对称；false 时只画上半部分 */
    mirrored: boolean,
    barStyle: BarStyle,
    hollow: boolean,
    outline: boolean
  ): void {
    const ctx = this.ctx
    const denom = n > 1 ? n - 1 : 1
    const pitch = n > 1 ? x[1] - x[0] : barWidth
    const colorAt = (i: number): string | CanvasGradient =>
      useSpectrumColor && colors ? spectrumColorAt(colors, i / denom, levels[i]) : fallback

    // 形态绘制上下文：抽出来的绘制器只依赖这个对象
    const paintContext: ShapeContext = {
      ctx,
      halfs,
      n,
      x,
      edgeAlpha,
      levels,
      barWidth,
      radius,
      centerY,
      colors,
      ends,
      fallback,
      useSpectrumColor,
      verticalGradient,
      intensity,
      mirrored,
      barStyle,
      hollow,
      outline,
      colorAt,
      pitch,
      cssWidth: this.cssWidth,
      cssHeight: this.cssHeight,
      barPath: (c, bx, topY, w, h, r, style) => this.barPath(c, bx, topY, w, h, r, style)
    }

    // 已抽成独立模块的形态直接委派，不再进 switch。
    // 新形态优先加进 SHAPE_PAINTERS，让主文件不再无限膨胀。
    const external = SHAPE_PAINTERS[shape]
    if (external) {
      external(paintContext)
      return
    }

    switch (shape) {
      default: {
        // 对称柱：经典形态。
        // 三层叠加增强表现力：
        //   1) 外发光层（粗描边模拟柔光）
        //   2) 主体（纵向渐变，顶亮底暗）
        //   3) 柱顶高光条
        const glow = intensity * 0.9
        for (let i = 0; i < n; i++) {
          const half = halfs[i]
          if (half < 0.5) continue
          const alpha = edgeAlpha[i]
          // colorAt 可能返回字符串（频谱逐柱上色）或 CanvasGradient（整条横向渐变）。
          // 两者都要保留：之前把它统一折成 ends.first 纯色，横向渐变就丢了。
          const base = colorAt(i)
          const glowColor = typeof base === 'string' ? base : ends.last

          // 单侧模式下每根柱只有向上的那一半高度
          const height = mirrored ? half * 2 : half
          const topY = centerY - half

          // 1) 外发光：两层叠加，近处亮、远处柔
          if (glow > 0.05) {
            ctx.save()
            ctx.globalCompositeOperation = 'lighter'
            ctx.lineJoin = 'round'
            ctx.strokeStyle = glowColor
            // 远层：很宽很淡，负责扩散
            ctx.globalAlpha = alpha * 0.1 * glow
            ctx.lineWidth = Math.max(10, barWidth * 3.6)
            this.barPath(ctx, x[i], topY, barWidth, height, radius, barStyle)
            ctx.stroke()
            // 近层：贴着柱体，负责亮边
            ctx.globalAlpha = alpha * 0.32 * glow
            ctx.lineWidth = Math.max(4, barWidth * 1.5)
            this.barPath(ctx, x[i], topY, barWidth, height, radius, barStyle)
            ctx.stroke()
            ctx.restore()
          }

          // 2) 主体：分节柱单独走一套；其余按轮廓填充（可镂空）
          ctx.globalAlpha = alpha
          if (hollow) {
            // 镂空必须优先于渐变分支：否则默认配置（纵向渐变开着）下
            // 会先走 fill 分支，镂空开关看起来完全没反应。
            this.barPath(ctx, x[i], topY, barWidth, height, radius, barStyle)
            ctx.lineWidth = Math.max(1, Math.min(2.4, barWidth * 0.42))
            ctx.strokeStyle = base
            ctx.stroke()
          } else if (barStyle === 'segmented') {
            this.drawSegmentedBar(ctx, x[i], topY, barWidth, height, base)
          } else if (verticalGradient && typeof base === 'string' && barStyle === 'flat') {
            // 纵向渐变只对平直柱有意义：刀刃/梯形的轮廓不是矩形，
            // 渐变条按矩形铺会溢出轮廓。
            this.effects.drawVerticalGradientBar(
              ctx,
              x[i],
              topY,
              barWidth,
              height,
              radius,
              base,
              0.35 * (levels[i] * 0.6 + 0.4)
            )
          } else {
            this.barPath(ctx, x[i], topY, barWidth, height, radius, barStyle)
            ctx.fillStyle = base
            ctx.fill()
          }

          // 2b) 独立描边：在填充之上再描一圈，强化轮廓
          if (outline && !hollow) {
            this.barPath(ctx, x[i], topY, barWidth, height, radius, barStyle)
            ctx.lineWidth = Math.max(0.8, Math.min(2, barWidth * 0.3))
            ctx.strokeStyle = glowColor
            ctx.stroke()
          }

          // 3) 柱顶高光：上下各一条，强化"发光端"的观感
          if (half > 6) {
            ctx.globalAlpha = alpha
            this.effects.drawTipHighlight(ctx, x[i], centerY - half, barWidth, '#ffffff', levels[i])
            if (mirrored) {
              this.effects.drawTipHighlight(ctx, x[i], centerY + half, barWidth, '#ffffff', levels[i])
            }
          }
        }
        break
      }
    }
  }

  /**
   * 环形/螺旋形态下，粒子要沿柱子实际位置朝外发射。
   * 这里把每根柱的外端坐标与朝外方向算好，供 ParticleField 使用。
   */
  private prepareRadialEmitters(shape: SpectrumShape, levels: Float32Array, n: number): void {
    if (this.emitX.length < n) {
      this.emitX = new Float32Array(n)
      this.emitY = new Float32Array(n)
      this.emitDX = new Float32Array(n)
      this.emitDY = new Float32Array(n)
    }
    const cx = this.cssWidth / 2
    const cy = this.cssHeight / 2
    if (shape === 'spokes') {
      const short2 = Math.min(this.cssWidth, this.cssHeight)
      const inner = short2 * 0.1
      const span = short2 * 0.36
      for (let i = 0; i < n; i++) {
        const angle = (i / n) * TAU - Math.PI / 2
        const r = inner + levels[i] * span
        this.emitX[i] = cx + Math.cos(angle) * r
        this.emitY[i] = cy + Math.sin(angle) * r
        this.emitDX[i] = Math.cos(angle)
        this.emitDY[i] = Math.sin(angle)
      }
      return
    }
    if (shape === 'radial') {
      const geo = ringGeometry(n, this.cssWidth, this.cssHeight, 0.2)
      for (let i = 0; i < n; i++) {
        const angle = ringAngle(i, n)
        const r = geo.innerRadius + levels[i] * geo.maxLength
        this.emitX[i] = cx + Math.cos(angle) * r
        this.emitY[i] = cy + Math.sin(angle) * r
        this.emitDX[i] = Math.cos(angle)
        this.emitDY[i] = Math.sin(angle)
      }
      return
    }
    // spiral
    const short = Math.min(this.cssWidth, this.cssHeight)
    const inner = short * 0.07
    const span = short * 0.36
    for (let i = 0; i < n; i++) {
      const angle = spiralAngle(i, n, 3)
      const r = spiralRadius(i, n, inner, span) + 6 + levels[i] * span * 0.42
      this.emitX[i] = cx + Math.cos(angle) * r
      this.emitY[i] = cy + Math.sin(angle) * r
      this.emitDX[i] = Math.cos(angle)
      this.emitDY[i] = Math.sin(angle)
    }
  }

  /**
   * 在柱端点触发冲击波。
   *
   * 只挑能量高的柱子，并按概率抽样 —— 全部一起爆会糊成一片噪点，
   * 随机挑选才有"这里敲一下、那里敲一下"的节奏感。
   */
  /** 单次冲击波最多几根柱子（细调参数 rippleCount） */
  private rippleCountLimit = 2

  private emitEndpointWaves(
    x: Float32Array,
    halfs: Float32Array,
    levels: Float32Array,
    n: number,
    barWidth: number,
    centerY: number,
    strength: number
  ): void {
    /*
     * 冲击波只出现在**最突出的几根柱子**上。
     *
     * 早先的做法是遍历所有柱子、按 level 概率生成，重拍时一帧能抛出十几个环，
     * 满屏乱飞的观感就是这么来的。而且环之间没有主次，看不出节奏。
     *
     * 现在改成：先挑出能量最高的 1~3 根，只有它们放环。
     * 这样每次 onset 都对应"最响的那一下"，环少而明确。
     */
    let first = -1
    let second = -1
    let third = -1
    for (let i = 0; i < n; i++) {
      const lv = levels[i]
      if (lv < 0.3) continue
      if (first < 0 || lv > levels[first]) {
        third = second
        second = first
        first = i
      } else if (second < 0 || lv > levels[second]) {
        third = second
        second = i
      } else if (third < 0 || lv > levels[third]) {
        third = i
      }
    }
    if (first < 0) return

    // 主环一定放；第二名要够响才补一个，避免变成"每拍都两个"
    const picks = [first]
    const wantCount = Math.round(this.rippleCountLimit)
    if (wantCount >= 2 && second >= 0 && levels[second] > levels[first] * 0.75) picks.push(second)
    if (wantCount >= 3 && third >= 0 && levels[third] > levels[first] * 0.85) picks.push(third)

    for (const i of picks) {
      const level = levels[i]
      const cx = x[i] + barWidth / 2
      const top = centerY - halfs[i]
      const bottom = centerY + halfs[i]
      // 强度跟能量走，但缩放收敛到一个稳定区间，避免大小乱跳
      const s = strength * (0.55 + level * 0.45)
      const scale = 0.8 + level * 0.5
      this.effects.waveAt(cx, top, s, scale)
      // 上下对称形态两端都闪
      if (this.mirrored && halfs[i] > 3) this.effects.waveAt(cx, bottom, s * 0.8, scale * 0.85)
    }
  }

  /**
   * 弹簧动画：把柱高拉向目标值，但带惯性。
   *
   * 调参依据：
   *   stiffness 决定回弹快慢，damping 决定超调多少。
   *   临界阻尼大致是 2*sqrt(stiffness)，取略小的值才能看到"冲过头再弹回"。
   *   dt 用真实帧间隔并夹到 1/30，避免卡顿时弹簧发散。
   */
  private applySpring(target: Float32Array, n: number, dt: number, bounceMul = 1): void {
    if (this.springPos.length < n) {
      this.springPos = new Float32Array(n)
      this.springVel = new Float32Array(n)
      // 首帧直接对齐，避免从 0 弹起来
      this.springPos.set(target.subarray(0, n))
    }
    const step = Math.min(dt, 1 / 30)
    /*
     * 弹簧参数：起跳要快，回落可以有余韵。
     *
     * 原来 stiffness=260（自然频率 ≈16 rad/s，到峰值约 195ms），
     * 叠加平滑层的时间常数后，声音响起时柱子明显要等一会才到高度。
     * 现在把上升段直接跟到目标（声音一响柱子立刻到位），
     * 只有回落走弹簧 —— 动感保留，延迟消除。
     */
    const stiffness = 620
    const damping = 34
    for (let i = 0; i < n; i++) {
      const delta = target[i] - this.springPos[i]
      if (delta > 0) {
        // 上升：立即到位（略加一点前冲，保留"冲过头"的弹性）
        this.springPos[i] = target[i]
        this.springVel[i] = (delta / Math.max(step, 1e-3)) * 0.15 * bounceMul
        continue
      }
      this.springVel[i] += (delta * stiffness - this.springVel[i] * damping) * step
      this.springPos[i] += this.springVel[i] * step
    }
    // 把弹簧后的高度写回，后续所有特效都基于这个值
    for (let i = 0; i < n; i++) target[i] = this.springPos[i]
  }

  private relayout(): void {
    const appearance = this.appearance
    if (!appearance || this.cssWidth === 0 || this.cssHeight === 0) return
    this.layout.configure({
      width: this.cssWidth,
      height: this.cssHeight,
      barWidth: appearance.barWidth,
      barGap: appearance.barGap,
      barRadius: appearance.barRadius,
      edgeFade: appearance.edgeFade,
      layoutMode: appearance.layoutMode,
      // 偏移只参与边缘淡出的位置计算，尺寸与布局不变；绘制靠 render() 的平移。
      // Layout 里按比例计算，所以这里换算成比例。
      offsetX: appearance.offsetX / Math.max(1, this.cssWidth)
    })
    this.gradient.rebuild(this.ctx, this.cssWidth, appearance.edgeFade, appearance.gradient)
  }
}

/**
 * 把颜色按比例向白色（factor > 0）或黑色（factor < 0）靠拢。
 * 用于从配色派生出"更亮的冷白"（高频星尘）和"更暗的冷灰"（氛围尘埃），
 * 保证粒子与频谱同源，而不是另外写死一套颜色。
 */

function liftTowardWhite(hex: string, factor: number): string {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex)
  if (!m) return hex
  const v = parseInt(m[1], 16)
  const ch = [(v >> 16) & 255, (v >> 8) & 255, v & 255]
  const target = factor >= 0 ? 255 : 0
  const k = Math.min(1, Math.abs(factor))
  const out = ch.map(c => Math.round(c + (target - c) * k))
  return `#${out.map(c => c.toString(16).padStart(2, '0')).join('')}`
}
