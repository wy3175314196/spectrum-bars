import type { StageBackground } from '../../shared/settings'
import { isLightStage } from './lightStages'

/**
 * 舞台背景：为频谱专门做的一层底图。
 *
 * 为什么不用 CSS 渐变：
 *   1. 频谱是 canvas 绘制的，背景也要在同一层，否则透明窗口下
 *      两层的透明度叠加会互相干扰（尤其粒子用了 lighter 混合）。
 *   2. 背景要随音乐能量呼吸，CSS 做不到逐帧。
 *
 * 性能约束：每帧重绘整幅渐变很贵，所以底色做成**缓存**——
 * 只有尺寸/预设/透明度变化时才重画到离屏画布，之后逐帧 drawImage。
 * 飘浮粒子不能缓存，但它们很轻（几十个圆点），逐帧画没问题。
 */

interface CacheKey {
  w: number
  h: number
  stage: StageBackground
  /**
   * 跟随配色时的两端色；不跟随为空串，进缓存键以区分。
   *
   * 刻意不含 opacity：底图本身与不透明度无关（它只在 drawImage 时用 globalAlpha 施加），
   * 放进键里会让拖「舞台不透明度」滑块的每一步都整幅重建离屏画布。
   */
  tintA: string
  tintB: string
}

/** 主题色串按原字符串缓存解析结果：每帧 split + filter 会持续制造垃圾 */
const tintCache = new Map<string, string[]>()
function parseTints(tints: string): string[] {
  const hit = tintCache.get(tints)
  if (hit) return hit
  const colors = tints.split('|').filter(Boolean)
  if (tintCache.size > 64) tintCache.clear()
  tintCache.set(tints, colors)
  return colors
}

/** 呼吸光晕的三团光：位置错开，中心主光 + 左上 / 右下辅光 */
const GLOW_SPOTS = [
  { x: 0.5, y: 0.5, r: 0.72, k: 1 },
  { x: 0.26, y: 0.34, r: 0.5, k: 0.55 },
  { x: 0.74, y: 0.68, r: 0.46, k: 0.45 }
]

export class StageBackgroundPainter {
  /** 用户自定义壁纸图片，由渲染层注入 */
  private customImage: HTMLImageElement | null = null
  private customKey = ''
  /** 当前背景是不是浅色（决定呼吸光晕与粒子的混合模式） */
  private lightStage = false

  private canvas: HTMLCanvasElement | null = null
  private key: CacheKey | null = null
  /** 呼吸光晕的渐变缓存：尺寸/明暗/颜色变化时才重建 */
  private glowKey = ''
  private glowCtx: CanvasRenderingContext2D | null = null
  private glowGradients: CanvasGradient[] = []

  /**
   * 背景飘浮粒子。
   *
   * 纯色渐变再好看也是「死的」——一片静止色块和会飘的微尘，
   * 观感差一个档次。这些粒子与频谱的粒子无关：它们属于背景，
   * 不受音频驱动，只是缓慢上升，给画面一点空气感。
   *
   * 用并行数组而不是对象数组：每帧要遍历全部粒子，
   * 结构体数组会带来大量属性查找。
   */
  private px: Float32Array = new Float32Array(0)
  private py: Float32Array = new Float32Array(0)
  private pvx: Float32Array = new Float32Array(0)
  private pvy: Float32Array = new Float32Array(0)
  private pr: Float32Array = new Float32Array(0)
  private pa: Float32Array = new Float32Array(0)
  private particleCount = 0
  private particleW = 0
  private particleH = 0

  /** 注入用户自定义壁纸。传 null 表示清除。 */
  setCustomImage(dataUrl: string | null): void {
    if (!dataUrl) {
      this.customImage = null
      this.customKey = ''
      return
    }
    if (dataUrl === this.customKey) return
    this.customKey = dataUrl
    const img = new Image()
    img.onload = () => {
      // 只有仍是最新那张时才采用，避免快速切换时旧图覆盖新图
      if (this.customKey === dataUrl) this.customImage = img
    }
    img.src = dataUrl
  }

  /** 释放离屏画布、缓存渐变与壁纸图；预览器卸载时调用 */
  dispose(): void {
    this.canvas = null
    this.key = null
    this.customImage = null
    this.customKey = ''
    this.glowGradients = []
    this.glowKey = ''
    this.glowCtx = null
  }

  draw(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    stage: StageBackground,
    opacity: number,
    energy: number,
    /** 是否让底色跟随频谱配色 */
    followPalette = false,
    /** 频谱两端色，followPalette 时用来染色 */
    tintA = '',
    tintB = '',
    /** 壁纸自己的不透明度，与主题背景的 opacity 分开 */
    imageOpacity = 1,
    /** 呼吸光晕与粒子的颜色（取主题主色） */
    breatheTint = '',
    /** 帧间隔秒数，用于推进粒子；<=0 表示只画不推进 */
    dt = 0
  ): void {
    if (w <= 0 || h <= 0) return

    // 自定义壁纸优先：用户既然传了图，就按 cover 铺满
    if (this.customImage) {
      const img = this.customImage
      this.lightStage = false
      /*
       * 不透明度绝不参与呼吸。
       *
       * 窗口是透明的，alpha 一降就等于把桌面露出来 ——
       * 「动一下背景」和「变透明」在用户眼里是两件完全不同的事。
       * 呼吸只画亮度，不动 alpha。
       */
      ctx.save()
      ctx.globalAlpha = Math.min(1, imageOpacity)
      const imgRatio = img.width / img.height
      const boxRatio = w / h
      let dw = w
      let dh = h
      let dx = 0
      let dy = 0
      if (imgRatio > boxRatio) {
        dh = h
        dw = h * imgRatio
        dx = (w - dw) / 2
      } else {
        dw = w
        dh = w / imgRatio
        dy = (h - dh) / 2
      }
      ctx.drawImage(img, dx, dy, dw, dh)
      ctx.restore()
      this.drawBreatheGlow(ctx, w, h, energy, imageOpacity, breatheTint)
      this.drawParticles(ctx, w, h, dt, breatheTint)
      return
    }

    if (stage === 'none') return

    const key: CacheKey = {
      w,
      h,
      stage,
      tintA: followPalette ? tintA : '',
      tintB: followPalette ? tintB : ''
    }
    this.lightStage = isLightStage(stage)
    if (!this.canvas || !this.sameKey(key)) {
      this.build(key)
      this.key = key
    }
    if (!this.canvas) return

    ctx.save()
    ctx.globalAlpha = Math.min(1, opacity)
    ctx.drawImage(this.canvas, 0, 0, w, h)
    ctx.restore()

    this.drawBreatheGlow(ctx, w, h, energy, opacity, breatheTint)
    this.drawParticles(ctx, w, h, dt, breatheTint)
  }

  /**
   * 主题色的呼吸光晕。
   *
   * 只有明暗变化时，背景看起来只是「闪了一下」；叠一层主题色的柔光
   * 随能量涨落，才让背景和当前主题、当前这首曲子产生关联。
   *
   * 光晕不止一种颜色：单色呼吸太单调，这里用两份不同色相的光叠在一起，
   * 呼吸时两种颜色交替占上风，画面才有层次。
   */
  private drawBreatheGlow(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    energy: number,
    opacity: number,
    tints: string
  ): void {
    if (!tints || energy <= 0.02) return
    const colors = parseTints(tints)
    if (colors.length === 0) return

    const light = this.lightStage
    const peak = (light ? 0.8 : 0.42) * energy * Math.min(1, opacity)
    if (peak <= 0.01) return

    /*
     * 渐变对象按「尺寸 + 明暗 + 颜色」缓存，逐帧只改 globalAlpha。
     *
     * 原来的写法每帧建 3 个径向渐变 + 9 个 rgba 字符串；
     * 颜色与几何都不随时间变，变的只有强度，而强度正好等价于整体 alpha。
     */
    const key = `${w}x${h}|${light ? 1 : 0}|${tints}`
    if (key !== this.glowKey || this.glowCtx !== ctx) {
      this.glowKey = key
      this.glowCtx = ctx
      this.glowGradients = GLOW_SPOTS.map((s, i) => {
        const color = colors[i % colors.length]
        const g = ctx.createRadialGradient(
          w * s.x,
          h * s.y,
          0,
          w * s.x,
          h * s.y,
          Math.max(w, h) * (light && i === 0 ? 0.62 : s.r)
        )
        g.addColorStop(0, withAlpha(color, 1))
        g.addColorStop(0.45, withAlpha(color, 0.4))
        g.addColorStop(1, withAlpha(color, 0))
        return g
      })
    }

    ctx.save()
    ctx.globalCompositeOperation = light ? 'multiply' : 'lighter'
    for (let i = 0; i < GLOW_SPOTS.length; i++) {
      const a = peak * GLOW_SPOTS[i].k
      if (a <= 0.008) continue
      ctx.globalAlpha = Math.min(1, a)
      ctx.fillStyle = this.glowGradients[i]
      ctx.fillRect(0, 0, w, h)
    }
    ctx.restore()
  }

  /**
   * 按画布尺寸重建粒子池。
   *
   * 密度按面积算：小窗口不至于太密，4K 屏也不会稀稀拉拉。
   * 上限压住，避免超大屏上几千个点拖慢渲染。
   */
  private ensureParticles(w: number, h: number): void {
    if (this.particleW === w && this.particleH === h && this.particleCount > 0) return
    this.particleW = w
    this.particleH = h
    const count = Math.max(28, Math.min(160, Math.round((w * h) / 14000)))
    this.particleCount = count
    this.px = new Float32Array(count)
    this.py = new Float32Array(count)
    this.pvx = new Float32Array(count)
    this.pvy = new Float32Array(count)
    this.pr = new Float32Array(count)
    this.pa = new Float32Array(count)

    for (let i = 0; i < count; i++) {
      this.px[i] = Math.random() * w
      this.py[i] = Math.random() * h
      // 主要往上飘，横向轻微游移，像空气里的尘埃
      this.pvy[i] = -(5 + Math.random() * 16)
      this.pvx[i] = (Math.random() - 0.5) * 8
      this.pr[i] = 0.7 + Math.random() * 1.8
      this.pa[i] = 0.2 + Math.random() * 0.45
    }
  }

  /**
   * 绘制并推进背景粒子。
   *
   * @param dt 距上一帧的秒数；<=0 时只画不推进（首帧/暂停）
   * @param tints 主题色串（用 | 分隔），粒子轮流取色
   */
  private drawParticles(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    dt: number,
    tints: string
  ): void {
    if (!tints) return
    const colors = parseTints(tints)
    if (colors.length === 0) return

    this.ensureParticles(w, h)
    const n = this.particleCount
    if (n === 0) return

    ctx.save()
    // 浅色底用正常混合，深色底用 lighter 让粒子像发光的尘
    ctx.globalCompositeOperation = this.lightStage ? 'source-over' : 'lighter'

    for (let i = 0; i < n; i++) {
      if (dt > 0) {
        this.px[i] += this.pvx[i] * dt
        this.py[i] += this.pvy[i] * dt
        // 飘出上边界就从底部回来，循环使用
        if (this.py[i] < -10) {
          this.py[i] = h + 8
          this.px[i] = Math.random() * w
        }
        if (this.px[i] < -10) this.px[i] = w + 8
        else if (this.px[i] > w + 10) this.px[i] = -8
      }
      ctx.globalAlpha = this.pa[i]
      ctx.fillStyle = colors[i % colors.length]
      ctx.beginPath()
      ctx.arc(this.px[i], this.py[i], this.pr[i], 0, Math.PI * 2)
      ctx.fill()
    }

    ctx.restore()
  }

  private sameKey(k: CacheKey): boolean {
    const c = this.key
    return (
      !!c && c.w === k.w && c.h === k.h && c.stage === k.stage && c.tintA === k.tintA && c.tintB === k.tintB
    )
  }

  private build(k: CacheKey): void {
    const canvas = this.canvas ?? document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(k.w))
    canvas.height = Math.max(1, Math.round(k.h))
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    this.canvas = canvas
    ctx.clearRect(0, 0, k.w, k.h)

    switch (k.stage) {
      case 'night':
        this.paintNight(ctx, k.w, k.h, k.tintA)
        break
      case 'aurora':
        this.paintAurora(ctx, k.w, k.h, k.tintA, k.tintB)
        break
      case 'ember':
        this.paintEmber(ctx, k.w, k.h, k.tintA, k.tintB)
        break
      case 'deep':
        this.paintDeep(ctx, k.w, k.h, k.tintB)
        break
      case 'mono':
        this.paintMono(ctx, k.w, k.h, k.tintA)
        break
      case 'glass':
        this.paintGlass(ctx, k.w, k.h)
        break
      case 'paper':
        this.paintPaper(ctx, k.w, k.h)
        break
      case 'cobalt':
        this.paintCobalt(ctx, k.w, k.h)
        break
      case 'nebula':
        this.paintNebula(ctx, k.w, k.h)
        break
      case 'inkpaper':
        this.paintInkPaper(ctx, k.w, k.h)
        break
      case 'grid':
        this.paintGrid(ctx, k.w, k.h)
        break
      default:
        break
    }
  }

  /** 夜幕：上深下浅的纵向渐变 */
  private paintNight(ctx: CanvasRenderingContext2D, w: number, h: number, tintA: string): void {
    const g = ctx.createLinearGradient(0, 0, 0, h)
    g.addColorStop(0, '#05070f')
    g.addColorStop(0.45, '#0a1329')
    g.addColorStop(0.75, '#122040')
    g.addColorStop(1, '#1a2c50')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)

    const glow = ctx.createRadialGradient(w / 2, h * 0.98, 0, w / 2, h * 0.98, w * 0.6)
    glow.addColorStop(0, withAlpha(tintA || '#3c8cff', 0.22))
    glow.addColorStop(1, withAlpha(tintA || '#3c8cff', 0))
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
  }

  /** 极光：两团错位的青紫光晕 */
  private paintAurora(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    tintA: string,
    tintB: string
  ): void {
    ctx.fillStyle = '#04060e'
    ctx.fillRect(0, 0, w, h)

    const blobs = [
      { x: 0.28, y: 0.35, r: 0.7, c: withAlpha(tintA || '#28c8be', 0.28) },
      { x: 0.72, y: 0.55, r: 0.75, c: withAlpha(tintB || '#785aff', 0.26) },
      { x: 0.5, y: 0.9, r: 0.5, c: withAlpha(tintA || '#1e78dc', 0.2) }
    ]
    for (const b of blobs) {
      const g = ctx.createRadialGradient(w * b.x, h * b.y, 0, w * b.x, h * b.y, Math.max(w, h) * b.r)
      g.addColorStop(0, b.c)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
    }
  }

  /** 余烬：暖橙从底部往上烧 */
  private paintEmber(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    tintA: string,
    tintB: string
  ): void {
    const g = ctx.createLinearGradient(0, h, 0, 0)
    g.addColorStop(0, '#2a0f06')
    g.addColorStop(0.4, '#160a08')
    g.addColorStop(1, '#080506')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)

    const glow = ctx.createRadialGradient(w / 2, h, 0, w / 2, h, w * 0.55)
    glow.addColorStop(0, withAlpha(tintA || '#ff7828', 0.3))
    glow.addColorStop(0.5, withAlpha(tintB || '#c83c14', 0.12))
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
  }

  /** 深空：近黑打底 + 极弱星点 */
  private paintDeep(ctx: CanvasRenderingContext2D, w: number, h: number, tintB: string): void {
    ctx.fillStyle = '#01020a'
    ctx.fillRect(0, 0, w, h)

    // 星点用确定性伪随机，保证每次重建位置一致（不会闪）
    let seed = 1337
    const rand = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed / 0x7fffffff
    }
    const count = Math.round((w * h) / 9000)
    for (let i = 0; i < count; i++) {
      const x = rand() * w
      const y = rand() * h
      const r = rand() * 1.2 + 0.3
      const a = 0.15 + rand() * 0.4
      ctx.fillStyle = withAlpha(tintB || '#c8e1ff', a)
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  /** 灰阶：中性灰渐变 */
  private paintMono(ctx: CanvasRenderingContext2D, w: number, h: number, tintA: string): void {
    const g = ctx.createLinearGradient(0, 0, 0, h)
    g.addColorStop(0, '#101216')
    g.addColorStop(0.6, '#1b1f26')
    g.addColorStop(1, tintA ? withAlpha(tintA, 0.16) : '#262c35')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
  }

  /** 冷灰玻璃：上浅下深的冷色渐变 + 底部横向高光 */
  private paintGlass(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const g = ctx.createLinearGradient(0, 0, 0, h)
    g.addColorStop(0, '#eef2f6')
    g.addColorStop(0.38, '#d5dde5')
    g.addColorStop(0.68, '#b6c2cf')
    g.addColorStop(1, '#9aa8b8')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    const bands = [
      { y: 0.72, h: 0.1, a: 0.16 },
      { y: 0.82, h: 0.14, a: 0.22 },
      { y: 0.93, h: 0.1, a: 0.14 }
    ]
    for (const b of bands) {
      const bg = ctx.createLinearGradient(0, h * b.y, w, h * (b.y + b.h))
      bg.addColorStop(0, 'rgba(255,255,255,0)')
      bg.addColorStop(0.35, `rgba(255,255,255,${b.a})`)
      bg.addColorStop(0.6, 'rgba(210,230,255,0)')
      bg.addColorStop(0.8, `rgba(255,255,255,${b.a * 0.7})`)
      bg.addColorStop(1, 'rgba(255,255,255,0)')
      ctx.fillStyle = bg
      ctx.fillRect(0, h * b.y, w, h * b.h)
    }
    ctx.restore()
  }

  /**
   * 纸面：中性灰白渐变 + 同心涟漪。
   *
   * 去掉了原来的逐像素噪点：那层「磨砂」在深色细线旁边
   * 会把干净的印刷感变成脏兮兮的颗粒感，用户明确要去掉。
   * 只留涟漪——它才是这张图里真正有信息的部分。
   */
  private paintPaper(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const g = ctx.createLinearGradient(0, 0, 0, h)
    g.addColorStop(0, '#f6f7f8')
    g.addColorStop(0.55, '#eceded')
    g.addColorStop(1, '#e1e2e3')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)

    const cx = w / 2
    const cy = h / 2
    const maxR = Math.min(w, h) * 0.62
    for (let ring = 1; ring <= 5; ring++) {
      const r = maxR * (ring / 5)
      ctx.strokeStyle = `rgba(120,130,145,${Math.max(0.015, 0.1 - ring * 0.017).toFixed(3)})`
      ctx.lineWidth = 1 + ring * 0.7
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.stroke()
    }
  }

  /** 钴蓝：中灰蓝径向底 */
  private paintCobalt(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    ctx.fillStyle = '#39424f'
    ctx.fillRect(0, 0, w, h)

    const outer = ctx.createRadialGradient(w / 2, h * 0.42, 0, w / 2, h * 0.42, Math.max(w, h) * 0.72)
    outer.addColorStop(0, 'rgba(86,102,122,0.95)')
    outer.addColorStop(0.45, 'rgba(58,70,84,0.92)')
    outer.addColorStop(1, 'rgba(26,32,40,1)')
    ctx.fillStyle = outer
    ctx.fillRect(0, 0, w, h)

    const inner = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.min(w, h) * 0.3)
    inner.addColorStop(0, 'rgba(108,126,150,0.28)')
    inner.addColorStop(1, 'rgba(108,126,150,0)')
    ctx.fillStyle = inner
    ctx.fillRect(0, 0, w, h)
  }
  /**
   * 星云：深空紫蓝云团 + 星点。
   *
   * 参考图的关键是"有厚度的云"而不是一片均匀的紫：
   * 用几团大小不一、色相略有差异的径向渐变叠在一起，
   * 再撒一层星点，就有星云的层次。
   */
  private paintNebula(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const base = ctx.createLinearGradient(0, 0, w, h)
    base.addColorStop(0, '#070514')
    base.addColorStop(0.5, '#0d0a24')
    base.addColorStop(1, '#05040f')
    ctx.fillStyle = base
    ctx.fillRect(0, 0, w, h)

    const clouds = [
      { x: 0.62, y: 0.32, r: 0.55, c: 'rgba(120,60,190,0.34)' },
      { x: 0.34, y: 0.58, r: 0.6, c: 'rgba(60,80,200,0.3)' },
      { x: 0.78, y: 0.7, r: 0.45, c: 'rgba(200,80,160,0.22)' },
      { x: 0.5, y: 0.85, r: 0.5, c: 'rgba(90,140,230,0.18)' }
    ]
    for (const b of clouds) {
      const g = ctx.createRadialGradient(w * b.x, h * b.y, 0, w * b.x, h * b.y, Math.max(w, h) * b.r)
      g.addColorStop(0, b.c)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, w, h)
    }

    // 星点：确定性伪随机，重建时位置不变
    let seed = 424242
    const rand = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff
      return seed / 0x7fffffff
    }
    const count = Math.round((w * h) / 5200)
    for (let i = 0; i < count; i++) {
      const x = rand() * w
      const y = rand() * h
      const r = rand() * 1.1 + 0.25
      const a = 0.2 + rand() * 0.6
      ctx.fillStyle = `rgba(225,235,255,${a.toFixed(3)})`
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  /**
   * 纸墨：暖米色纸面 + 一道斜向光。
   *
   * 参考图的立体感来自左上那道光把纸面分成了明暗两块，
   * 而不是靠噪点。所以这里用一条斜向渐变切出明暗，
   * 比撒噪点干净得多。
   */
  private paintInkPaper(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const base = ctx.createLinearGradient(0, 0, 0, h)
    base.addColorStop(0, '#efe7d8')
    base.addColorStop(0.55, '#e6dccb')
    base.addColorStop(1, '#d8ccb8')
    ctx.fillStyle = base
    ctx.fillRect(0, 0, w, h)

    // 斜向光带：从左上扫到右下，模拟侧光
    const beam = ctx.createLinearGradient(0, 0, w * 0.75, h)
    beam.addColorStop(0, 'rgba(255,255,255,0.55)')
    beam.addColorStop(0.35, 'rgba(255,255,255,0.18)')
    beam.addColorStop(0.55, 'rgba(255,255,255,0)')
    beam.addColorStop(1, 'rgba(120,100,70,0.12)')
    ctx.fillStyle = beam
    ctx.fillRect(0, 0, w, h)
  }

  /**
   * 网格：近黑底 + 极淡的青色网格线。
   *
   * 网格不抢主体，只是给纯黑一个"坐标系"，让画面显得有纵深。
   * 线宽固定 1px，透明度很低，靠叠加数量形成质感。
   */
  private paintGrid(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    ctx.fillStyle = '#03070c'
    ctx.fillRect(0, 0, w, h)

    // 中心一层很弱的蓝光，避免死黑
    const glow = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.5)
    glow.addColorStop(0, 'rgba(20,90,160,0.28)')
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)

    const step = Math.max(80, Math.round(Math.min(w, h) / 9))
    ctx.strokeStyle = 'rgba(120,190,240,0.07)'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let x = 0; x <= w; x += step) {
      ctx.moveTo(x, 0)
      ctx.lineTo(x, h)
    }
    for (let y = 0; y <= h; y += step) {
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
    }
    ctx.stroke()
  }
}

/** #rrggbb → rgba(...)，用于给底色叠加主题色 */
function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return hex
  const n = parseInt(m[1], 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  const a = Math.max(0, Math.min(1, alpha)).toFixed(3)
  return `rgba(${r},${g},${b},${a})`
}
