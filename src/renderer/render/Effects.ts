import type { GradientColors } from '../../shared/settings'

/** 流光周期：光带从柱底走到柱顶花多久（秒） */
const FLOW_SPEED = 0.9
/** 一个周期里光带可见的时间占比 */
const FLOW_WINDOW = 0.45
/** 每个周期出现流光的概率；其余周期这根柱不亮 */
const FLOW_APPEAR_CHANCE = 0.5

/** 确定性的 0..1 伪随机：同一个输入永远给同一个值，帧间不会抖 */
function hash01(seed: number): number {
  const v = Math.sin(seed) * 43758.5453
  return v - Math.floor(v)
}

/**
 * 视觉特效集合：辉光、能量流光、声波曲线、背景光晕、景深。
 *
 * 全部在 Canvas 2D 上实现，帧内不分配对象：
 * 渐变色标只存数值，光晕与波形复用预分配数组。
 */
export class Effects {
  /** 时间累计，驱动流光与光晕的呼吸 */
  private time = 0
  /** 声波曲线的采样点，预分配 */
  private waveBuf = new Float32Array(0)
  private readonly wavePoints = 96

  tick(dt: number): void {
    this.time += dt
  }

  get elapsed(): number {
    return this.time
  }

  /**
   * 端点冲击波：从某根柱子的顶端爆开一圈，并闪一下。
   * 和整屏涟漪不同，它是局部的 —— 贴着柱子冒出来，
   * 观感是"这里敲了一下"，而不是"整个画面在震动"。
   */
  private endpointWaves: Array<{ x: number; y: number; born: number; strength: number; scale: number }> = []

  /** 在指定坐标触发一次端点冲击 */
  waveAt(x: number, y: number, strength: number, scale = 1): void {
    // 上限 48 个，密集鼓点时自动淘汰最老的
    if (this.endpointWaves.length >= 48) this.endpointWaves.shift()
    this.endpointWaves.push({
      x,
      y,
      born: this.time,
      strength: Math.min(1, Math.max(0.25, strength)),
      scale: Math.min(1.8, Math.max(0.4, scale))
    })
  }

  /** 绘制端点冲击：中心亮点（前段）+ 扩散圆环（后段） */
  drawEndpointWaves(
    ctx: CanvasRenderingContext2D,
    color: string,
    intensity: number,
    /** 生命周期倍率（rippleLife） */
    lifeMul = 1,
    /** 半径倍率（rippleSize） */
    sizeMul = 1
  ): void {
    if (this.endpointWaves.length === 0) return
    const life = Math.max(0.05, 0.8 * lifeMul)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (let i = this.endpointWaves.length - 1; i >= 0; i--) {
      const w = this.endpointWaves[i]
      const age = this.time - w.born
      if (age > life) {
        this.endpointWaves.splice(i, 1)
        continue
      }
      const t = age / life
      const fade = (1 - t) * (1 - t)
      const alpha = fade * 1.25 * w.strength * intensity
      if (alpha < 0.005) continue

      // 扩散圆环：半径要够大才看得出"扩散"，30px 在 4K 屏上几乎不可见
      const radius = (4 + t * 58 * w.scale) * sizeMul
      // 外层柔光，让环有厚度
      ctx.strokeStyle = withAlpha(color, alpha * 0.35)
      ctx.lineWidth = Math.max(2, 9 * (1 - t) * w.scale)
      ctx.beginPath()
      ctx.arc(w.x, w.y, radius, 0, 6.283185307179586)
      ctx.stroke()
      // 主线
      ctx.strokeStyle = withAlpha(color, alpha)
      ctx.lineWidth = Math.max(1.2, 3.6 * (1 - t) * w.scale)
      ctx.beginPath()
      ctx.arc(w.x, w.y, radius, 0, 6.283185307179586)
      ctx.stroke()

      // 起始闪点：只在最开始 40% 的时间存在，模拟"啪"的一下
      if (t < 0.4) {
        const flashT = 1 - t / 0.4
        const dotR = (3 + 15 * w.scale) * flashT * flashT
        if (dotR > 0.5) {
          ctx.fillStyle = withAlpha('#ffffff', Math.min(1, alpha * 1.6))
          ctx.beginPath()
          ctx.arc(w.x, w.y, dotR, 0, 6.283185307179586)
          ctx.fill()
        }
      }
    }
    ctx.restore()
  }

  /**
   * 柱体纵向渐变：同一根柱从顶到底做明度变化，
   * 模拟"上方有光源"的观感，比纯色柱立体得多。
   *
   * 性能记录（实测数据，别再"优化"回去）：
   * 试过预渲染成 8×256 贴图 + 三段 drawImage + clip 裁圆角，
   * 结果是 p95 从 16.8ms 涨到 33.4ms、60fps 掉到 52fps —— 更慢。
   * 原因：每根柱一次 clip() 是昂贵操作，三次 drawImage 在小矩形上的
   * 光栅化开销也远超一次 createLinearGradient（后者是懒求值的，很便宜）。
   * 所以这里维持"逐柱建渐变"的原写法。
   */
  drawVerticalGradientBar(
    ctx: CanvasRenderingContext2D,
    x: number,
    topY: number,
    width: number,
    height: number,
    radius: number,
    color: string,
    lift: number
  ): void {
    if (height < 1) return
    const g = ctx.createLinearGradient(0, topY, 0, topY + height)
    g.addColorStop(0, shade(color, 1 + lift))
    g.addColorStop(0.55, color)
    g.addColorStop(1, shade(color, 1 - lift * 0.75))
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.roundRect(x, topY, width, height, radius)
    ctx.fill()
  }

  /**
   * 带外发光的描边：同一路径画三层，由宽到窄、由淡到实。
   *
   * 不用 shadowBlur —— 它在几百个图元下会严重拖帧。
   * 多层描边的开销是线性的，观感接近，性能可控。
   */
  strokeGlow(
    ctx: CanvasRenderingContext2D,
    path: () => void,
    color: string,
    width: number,
    intensity: number
  ): void {
    if (intensity <= 0.02) return
    const layers = [
      { w: width * 4.5, a: 0.06 * intensity },
      { w: width * 2.4, a: 0.12 * intensity },
      { w: width, a: 0.95 }
    ]
    for (const layer of layers) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.lineWidth = layer.w
      ctx.strokeStyle = withAlpha(color, layer.a)
      path()
      ctx.stroke()
      ctx.restore()
    }
  }

  /** 带外发光的填充：先用粗描边铺一层柔光，再填实心主体 */
  fillGlow(
    ctx: CanvasRenderingContext2D,
    path: () => void,
    color: string,
    intensity: number,
    spread = 6
  ): void {
    if (intensity > 0.02) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = 0.15 * intensity
      ctx.strokeStyle = color
      // 用粗描边模拟柔光：ctx.filter 的 blur 在每个图元上开销极高，会拖垮帧率
      ctx.lineWidth = spread
      ctx.lineJoin = 'round'
      path()
      ctx.stroke()
      ctx.restore()
    }
    ctx.fillStyle = color
    path()
    ctx.fill()
  }

  /**
   * 柱顶高光：一条短亮线，模拟灯光打在柱端。
   * 比整体提亮更有"发光体"的实感。
   */
  drawTipHighlight(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    color: string,
    strength: number
  ): void {
    if (strength <= 0.05) return
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = Math.min(1, 0.55 + strength * 0.45)
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(x, y - 1.5, width, 3, 1.5)
    ctx.fill()
    ctx.restore()
  }

  /**
   * 背景光晕：底部中央一团柔和亮色，从下往上打光。
   * 用径向渐变模拟，强度随时间轻微呼吸。
   * @param energy 当前整体能量 0..1，让光晕跟着音乐起伏
   */
  drawAura(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    tint: string,
    energy: number,
    intensity: number,
    /**
     * 光晕中心。默认贴底居中（横向条形形态的"舞台灯"效果）。
     * 圆形形态（radial/spiral/spokes）必须传圆心 ——
     * 否则光会打在画面底部，和图形完全对不上。
     */
    center?: { x: number; y: number },
    /** 亮度倍率 */
    strengthMul = 1,
    /** 半径倍率 */
    sizeMul = 1
  ): void {
    const breath = 0.82 + Math.sin(this.time * 1.4) * 0.18
    // 光晕是"隐约的一层"，强度上限压得很低。
    // 这里不用 lighter 混合：透明窗口下它会和桌面壁纸叠加，很容易糊成一片白。
    const strength = (0.04 + energy * 0.12) * breath * intensity * strengthMul
    if (strength <= 0.006) return
    const cx = center?.x ?? width / 2
    const cy = center?.y ?? height * 0.98
    const radius =
      (center ? Math.max(width * 0.24, height * 0.3) : Math.max(width * 0.24, height * 0.8)) * sizeMul
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius)
    g.addColorStop(0, withAlpha(tint, strength))
    g.addColorStop(0.3, withAlpha(tint, strength * 0.35))
    g.addColorStop(1, withAlpha(tint, 0))
    ctx.save()
    ctx.fillStyle = g
    ctx.fillRect(0, 0, width, height)
    ctx.restore()
  }

  /**
   * 平滑声波曲线：把柱高串成一条正弦状折线，叠在柱体之上。
   * 用二次贝塞尔把采样点连成平滑曲线，避免锯齿。
   */
  drawWaveform(
    ctx: CanvasRenderingContext2D,
    levels: Float32Array,
    count: number,
    width: number,
    centerY: number,
    maxHalf: number,
    color: string,
    intensity: number,
    /** 是否画下半部分镜像。关闭"上下对称"后不应再出现对称波形 */
    mirrored = true
  ): void {
    if (count < 2) return
    const step = Math.max(1, Math.floor(count / this.wavePoints))
    const points = Math.ceil(count / step)
    if (this.waveBuf.length < points) this.waveBuf = new Float32Array(points)
    const buf = this.waveBuf
    // 取每段的最大值作为包络，再做两点平滑，避免单根尖峰把曲线拉爆
    let k = 0
    for (let i = 0; i < count; i += step) {
      let peak = 0
      const end = Math.min(count, i + step)
      for (let j = i; j < end; j++) if (levels[j] > peak) peak = levels[j]
      buf[k++] = peak
    }
    if (k < 2) return
    // 强平滑：曲线要"柔"，不能跟着单根柱子抖动
    for (let pass = 0; pass < 3; pass++) {
      let prev = buf[0]
      for (let i = 1; i < k - 1; i++) {
        const cur = (prev + buf[i] * 2 + buf[i + 1]) / 4
        buf[i] = cur
        prev = cur
      }
    }
    // 压到柱体包络以内并整体缩一档，曲线只在柱群内部流动，不会鼓出画面
    const amp = maxHalf * 0.62

    const dx = width / (k - 1)
    ctx.save()
    ctx.strokeStyle = color
    ctx.lineWidth = 1.6
    ctx.globalAlpha = 0.55 * intensity
    ctx.beginPath()
    // 从第一个点起，用相邻中点为控制点，末端对齐到下一段
    let prevX = 0
    let prevY = centerY - buf[0] * amp
    ctx.moveTo(prevX, prevY)
    for (let i = 1; i < k; i++) {
      const x = i * dx
      const y = centerY - buf[i] * amp
      const midX = (prevX + x) / 2
      const midY = (prevY + y) / 2
      ctx.quadraticCurveTo(prevX, prevY, midX, midY)
      prevX = x
      prevY = y
    }
    ctx.lineTo(prevX, prevY)
    ctx.stroke()

    // 镜像到下半部分，保持上下对称的构图。
    // 关闭"上下对称"时不画：否则波形仍是上下两条，与柱体单侧生长矛盾。
    if (mirrored) {
      ctx.beginPath()
      prevX = 0
      prevY = centerY + buf[0] * amp
      ctx.moveTo(prevX, prevY)
      for (let i = 1; i < k; i++) {
        const x = i * dx
        const y = centerY + buf[i] * amp
        const midX = (prevX + x) / 2
        const midY = (prevY + y) / 2
        ctx.quadraticCurveTo(prevX, prevY, midX, midY)
        prevX = x
        prevY = y
      }
      ctx.lineTo(prevX, prevY)
      ctx.stroke()
    }
    ctx.restore()
  }

  /**
   * 柱体辉光：在柱顶画一层柔光，音量越高越亮。
   *
   * 这里仍然逐柱建径向渐变 —— 试过预渲染成贴图再用 drawImage 缩放，
   * 但 bloom 半径常常只有几像素，128px 贴图缩到 8px 会严重走样，
   * 柔光变成硬边白圆，观感直接毁掉。圆小、渐变便宜，保持原实现更稳。
   */
  drawBloom(
    ctx: CanvasRenderingContext2D,
    x: number,
    topY: number,
    barWidth: number,
    radius: number,
    color: string,
    energy: number,
    intensity: number,
    /** 半径倍率（细调参数 bloomSize） */
    sizeMul = 1,
    /** 亮度倍率（细调参数 bloomBright） */
    brightMul = 1
  ): void {
    const strength = (0.25 + energy * 0.75) * intensity * brightMul
    if (strength <= 0.02) return
    const r = Math.max(barWidth * 2.2, radius * 3) * sizeMul
    const g = ctx.createRadialGradient(x + barWidth / 2, topY, 0, x + barWidth / 2, topY, r)
    g.addColorStop(0, withAlpha(color, 0.5 * strength))
    g.addColorStop(0.5, withAlpha(color, 0.16 * strength))
    g.addColorStop(1, withAlpha(color, 0))
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x + barWidth / 2, topY, r, 0, 6.283185307179586)
    ctx.fill()
    ctx.restore()
  }

  /**
   * 柱内能量流光：一条随时间上移的高亮带，**随机出现**。
   *
   * 早先是每根柱都在不停地循环流光，看起来像一排走马灯；
   * 现在每根柱在自己的周期里只亮一小段，而且每个周期都重新掷一次骰子
   * 决定要不要出现 —— 于是画面上是零星冒出来的流光，而不是齐步走。
   *
   * 不用 clip() 把光带限制在柱内 —— 每根柱一次 clip 实测很贵
   * （与被否决的纵向渐变方案是同一类开销）。光带宽度本来就等于柱宽，
   * 只需把上下两端夹到柱体范围内即可。
   */
  drawEnergyFlow(
    ctx: CanvasRenderingContext2D,
    x: number,
    topY: number,
    barWidth: number,
    height: number,
    color: string,
    phase: number,
    intensity: number
  ): void {
    if (height < 6) return
    const cycle = this.time * FLOW_SPEED + phase
    const t = cycle % 1
    // 这个周期掷一次骰子：一半的周期不出现
    if (hash01(Math.floor(cycle) * 12.9898 + phase * 78.233) > FLOW_APPEAR_CHANCE) return
    // 亮起的那一段里光带从柱底走到柱顶
    if (t > FLOW_WINDOW) return
    const u = t / FLOW_WINDOW
    const bandH = Math.min(18, height * 0.45)
    const y = topY + height * (1 - u) - bandH / 2
    const y0 = Math.max(topY, y - bandH / 2)
    const y1 = Math.min(topY + height, y + bandH / 2)
    if (y1 <= y0) return
    // 首尾淡入淡出，避免凭空出现与消失
    const fade = Math.min(1, u * 5, (1 - u) * 5)
    ctx.save()
    // 渐变仍按光带自身的坐标建，被夹掉的部分只是不画，边缘的过渡保持不变
    const g = ctx.createLinearGradient(0, y - bandH / 2, 0, y + bandH / 2)
    g.addColorStop(0, withAlpha(color, 0))
    g.addColorStop(0.5, withAlpha(color, 0.55 * intensity * fade))
    g.addColorStop(1, withAlpha(color, 0))
    ctx.fillStyle = g
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillRect(x, y0, barWidth, y1 - y0)
    ctx.restore()
  }

  /**
   * 景深：越靠画面边缘越模糊、越暗，形成前后景对比。
   * 用 alpha 衰减近似（Canvas 的 filter:blur 在每帧多次调用时太贵）。
   */
  applyDepth(ctx: CanvasRenderingContext2D, width: number, height: number, strength: number): void {
    if (strength <= 0.01) return
    const g = ctx.createLinearGradient(0, 0, width, 0)
    const edge = Math.min(0.42, 0.16 + strength * 0.22)
    // 只在两端压暗，中间完全透明；用普通混合避免把壁纸提亮
    g.addColorStop(0, `rgba(4, 8, 18, ${0.34 * strength})`)
    g.addColorStop(edge, 'rgba(4, 8, 18, 0)')
    g.addColorStop(1 - edge, 'rgba(4, 8, 18, 0)')
    g.addColorStop(1, `rgba(4, 8, 18, ${0.34 * strength})`)
    ctx.save()
    ctx.fillStyle = g
    ctx.fillRect(0, 0, width, height)
    ctx.restore()
  }
  /**
   * 居中亮核：在频谱基线位置画一条高亮的横向光带。
   *
   * 参考图共同的特征是「声音从一条发光的线里长出来」。
   * 这条线不是装饰——它给了频谱一个视觉基准，
   * 让上下对称的柱体看起来是从这道光里向两边生长。
   *
   * 极坐标形态没有横向基线，改用中心的一团柔光，
   * 效果是"能量从圆心向外辐射"。
   */
  /**
   * 居中亮核：一条发光的横线，中心有光体，光晕向上下羽化。
   *
   * 参考图的关键不是"画一条线"，而是**光从线里渗出来**：
   *   1. 中心是一个实心的发光体（最亮，接近纯白）
   *   2. 光晕以上下方向为主地羽化开 —— 用一个横向压扁的椭圆径向渐变实现，
   *      上下衰减得比左右快，于是看起来像"从中间向上下分开"
   *   3. 最外层是一条极细的高光线，把频谱的基线钉住
   *
   * 为什么不用线性渐变：线性渐变只有水平方向的明暗，光晕不会上下扩散，
   * 画面会变成"一条色带"而不是"一个发光的核"。
   */
  drawCoreGlow(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    centerY: number,
    color: string,
    energy: number,
    intensity: number,
    sizeMul = 1,
    /** 极坐标形态：在圆心画径向柔光而不是横线 */
    radial = false,
    /**
     * 浅色背景：改用 source-over 混合。
     *
     * 'lighter' 是相加混合，在浅色底上叠任何颜色都会迅速饱和成白色，
     * 蓝色光晕会直接烧成一团白。浅底要的是「染色」而不是「加光」。
     */
    lightBackground = false
  ): void {
    // 浅色底用 source-over 不会累加，要更高的不透明度才看得见
    const strength = (0.42 + energy * 0.58) * intensity * (lightBackground ? 2.1 : 1)
    if (strength <= 0.02) return

    ctx.save()
    ctx.globalCompositeOperation = lightBackground ? 'source-over' : 'lighter'

    if (radial) {
      const cx = width / 2
      const cy = height / 2
      const r = Math.min(width, height) * 0.34 * sizeMul
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
      g.addColorStop(0, withAlpha(color, 0.5 * strength))
      g.addColorStop(0.45, withAlpha(color, 0.16 * strength))
      g.addColorStop(1, withAlpha(color, 0))
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
      return
    }

    // 椭圆光体：把圆径向渐变横向拉伸，上下自然羽化
    const glowH = Math.max(6, height * (lightBackground ? 0.075 : 0.11) * sizeMul)
    const glowW = width * 0.62
    ctx.save()
    ctx.translate(width / 2, centerY)
    ctx.scale(glowW / glowH, 1)
    const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, glowH)
    halo.addColorStop(0, withAlpha(color, 0.62 * strength))
    halo.addColorStop(0.28, withAlpha(color, 0.3 * strength))
    halo.addColorStop(0.6, withAlpha(color, 0.09 * strength))
    halo.addColorStop(1, withAlpha(color, 0))
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(0, 0, glowH, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // 内层白芯：只在中段，模拟"过曝"
    const coreW = width * 0.26
    const coreG = ctx.createLinearGradient(width / 2 - coreW / 2, 0, width / 2 + coreW / 2, 0)
    coreG.addColorStop(0, withAlpha(color, 0))
    coreG.addColorStop(0.3, withAlpha(color, 0.34 * strength))
    coreG.addColorStop(0.5, withAlpha(color, 0.72 * strength))
    coreG.addColorStop(0.7, withAlpha(color, 0.34 * strength))
    coreG.addColorStop(1, withAlpha(color, 0))
    ctx.fillStyle = coreG
    ctx.fillRect(width / 2 - coreW / 2, centerY - 1.5, coreW, 3)

    // 最外层细高光线：整条基线，两端渐隐
    const lineG = ctx.createLinearGradient(0, 0, width, 0)
    lineG.addColorStop(0, withAlpha(color, 0))
    lineG.addColorStop(0.12, withAlpha(color, 0.12 * strength))
    lineG.addColorStop(0.5, withAlpha(color, 0.34 * strength))
    lineG.addColorStop(0.88, withAlpha(color, 0.12 * strength))
    lineG.addColorStop(1, withAlpha(color, 0))
    ctx.fillStyle = lineG
    ctx.fillRect(0, centerY - 0.75, width, 1.5)

    ctx.restore()
  }
}

/** 把 #rrggbb 转成带透明度的 rgba 字符串 */
export function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex)
  if (!m) return `rgba(255, 255, 255, ${alpha})`
  const v = parseInt(m[1], 16)
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${alpha})`
}

/**
 * 按系数调整颜色亮度，用于立体柱的顶面提亮、侧面压暗。
 * 输入支持 `rgb(...)` 与 `#rrggbb` 两种写法（渲染层两种都会产生）。
 */
export function shade(color: string, factor: number): string {
  let r = 255
  let g = 255
  let b = 255
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(color)
  if (rgb) {
    r = Number(rgb[1])
    g = Number(rgb[2])
    b = Number(rgb[3])
  } else {
    const hex = /^#([0-9a-fA-F]{6})$/.exec(color)
    if (hex) {
      const v = parseInt(hex[1], 16)
      r = (v >> 16) & 255
      g = (v >> 8) & 255
      b = v & 255
    }
  }
  const clamp = (v: number): number => Math.max(0, Math.min(255, Math.round(v * factor)))
  return `rgb(${clamp(r)}, ${clamp(g)}, ${clamp(b)})`
}

/**
 * 逐柱取色的缓存。
 *
 * 原始做法是每根柱调一次 spectrumColorAt：两次正则 + 两个临时数组 + 一个字符串，
 * 开着「按频率取色」时每帧最多 3n 次，是渲染层最大的垃圾来源。
 * 这里把色标预解析成数值，并按「柱序号 × 能量档位」缓存结果字符串 ——
 * 能量量化到 16 档（每档约 2% 的提亮差，肉眼看不出），稳定后零分配。
 */
export class SpectrumPalette {
  private stopsRef: readonly string[] | null = null
  private stops = new Float32Array(0)
  private stopCount = 0
  private cache: Array<string | undefined> = []
  private width = 0

  /** 色标或柱数变化时重建；每帧调用，只有真的变了才做事 */
  configure(stops: readonly string[], barCount: number): void {
    // 按引用比较：色标数组只在配色/情绪换档时才是新对象，每帧 join 一次等于白分配
    if (stops !== this.stopsRef) {
      this.stopsRef = stops
      this.stopCount = stops.length
      this.stops = new Float32Array(stops.length * 3)
      for (let i = 0; i < stops.length; i++) writeHex(this.stops, i * 3, stops[i])
      this.width = 0
    }
    if (barCount !== this.width) {
      this.width = barCount
      this.cache = new Array<string | undefined>(barCount * ENERGY_BUCKETS)
    }
  }

  /** 第 index 根柱在给定能量下的颜色 */
  at(index: number, t: number, energy: number): string {
    const bucket = energy <= 0 ? 0 : Math.min(ENERGY_BUCKETS - 1, Math.round(energy * (ENERGY_BUCKETS - 1)))
    const slot = index * ENERGY_BUCKETS + bucket
    const hit = this.cache[slot]
    if (hit !== undefined) return hit
    const color = colorFromParsed(this.stops, this.stopCount, t, bucket / (ENERGY_BUCKETS - 1))
    this.cache[slot] = color
    return color
  }
}

const ENERGY_BUCKETS = 16

function writeHex(target: Float32Array, offset: number, hex: string): void {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex)
  if (!m) {
    target[offset] = 255
    target[offset + 1] = 255
    target[offset + 2] = 255
    return
  }
  const v = parseInt(m[1], 16)
  target[offset] = (v >> 16) & 255
  target[offset + 1] = (v >> 8) & 255
  target[offset + 2] = v & 255
}

/** 在已解析的色标上按位置 t 采样，并按能量提亮 */
function colorFromParsed(stops: Float32Array, n: number, t: number, energy: number): string {
  let r = 255
  let g = 255
  let b = 255
  if (n === 1) {
    r = stops[0]
    g = stops[1]
    b = stops[2]
  } else if (n > 1) {
    const clamped = Math.max(0, Math.min(1, t))
    const pos = clamped * (n - 1)
    const i = Math.min(n - 2, Math.floor(pos))
    const f = pos - i
    const a = i * 3
    r = Math.round(stops[a] + (stops[a + 3] - stops[a]) * f)
    g = Math.round(stops[a + 1] + (stops[a + 4] - stops[a + 1]) * f)
    b = Math.round(stops[a + 2] + (stops[a + 5] - stops[a + 2]) * f)
  }
  if (energy <= 0) return `rgb(${r}, ${g}, ${b})`
  // 向白色混合提亮，但幅度控制在 35% 以内，避免过曝成白条。
  // 再按原色亮度二次衰减：暖色系（如余烬的橙红）本身已经很亮，
  // 同样的提亮量会把它们推到纯白，柱子看起来就"褪色"了。
  const luminance = (r * 0.299 + g * 0.587 + b * 0.114) / 255
  const brightGuard = Math.max(0.25, 1 - luminance * 0.75)
  const lift = Math.min(0.35, energy * 0.45) * brightGuard
  return `rgb(${Math.round(r + (255 - r) * lift)}, ${Math.round(g + (255 - g) * lift)}, ${Math.round(b + (255 - b) * lift)})`
}

/**
 * 按频率位置在多色标之间插值，并按能量提亮。
 * 低频偏首色、高频偏尾色，让颜色本身携带频率信息；
 * 越响的柱子越亮，画面才有层次而不是一片平铺的色带。
 *
 * 逐柱调用请改用 SpectrumPalette（缓存版）；这里保留给一次性取值。
 */
export function spectrumColorAt(colors: GradientColors, t: number, energy = 0): string {
  const clamped = t < 0 ? 0 : Math.min(t, 1)
  const rgb = sampleStops(colors.stops, clamped)
  if (energy <= 0) return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
  // 向白色混合提亮，但幅度控制在 35% 以内，避免过曝成白条。
  // 再按原色亮度二次衰减：暖色系（如余烬的橙红）本身已经很亮，
  // 同样的提亮量会把它们推到纯白，柱子看起来就"褪色"了。
  const luminance = (rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114) / 255
  const brightGuard = Math.max(0.25, 1 - luminance * 0.75)
  const lift = Math.min(0.35, energy * 0.45) * brightGuard
  const r = Math.round(rgb[0] + (255 - rgb[0]) * lift)
  const g = Math.round(rgb[1] + (255 - rgb[1]) * lift)
  const b = Math.round(rgb[2] + (255 - rgb[2]) * lift)
  return `rgb(${r}, ${g}, ${b})`
}

/** 在 N 个色标上按位置 t 采样，色标等距分布 */
function sampleStops(stops: string[], t: number): [number, number, number] {
  const n = stops.length
  if (n === 0) return [255, 255, 255]
  if (n === 1) return parseHex(stops[0])
  const pos = t * (n - 1)
  const i = Math.min(n - 2, Math.floor(pos))
  return mixRgb(stops[i], stops[i + 1], pos - i)
}

export function mixHex(a: string, b: string, t: number): string {
  const rgb = mixRgb(a, b, t)
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
}

function mixRgb(a: string, b: string, t: number): [number, number, number] {
  const ca = parseHex(a)
  const cb = parseHex(b)
  return [
    Math.round(ca[0] + (cb[0] - ca[0]) * t),
    Math.round(ca[1] + (cb[1] - ca[1]) * t),
    Math.round(ca[2] + (cb[2] - ca[2]) * t)
  ]
}

function parseHex(hex: string): [number, number, number] {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex)
  if (!m) return [255, 255, 255]
  const v = parseInt(m[1], 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}
