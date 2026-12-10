/**
 * 频谱粒子系统。
 *
 * 设计原则：粒子不是独立叠加的特效，而是**频谱能量的视觉外延**。
 * 所以它的输入全部来自音频分析结果，而不是定时器：
 *   bass   低频能量 → 爆发、径向斥力、光圈扩张
 *   mid    中频能量 → 湍流扰动、发射速率
 *   treble 高频能量 → 细碎喷射、闪烁、亮度
 *   mood   情绪值   → 全局密度、速度、饱和度
 *   onset  节拍瞬时 → 少量高光爆点
 *
 * 分四种主体形态（按频段自动选择，不是全局开关）：
 *   火花 spark   低频，大而快、短命，向外爆开
 *   余烬 ember   中频，中等体积、慢速上升、带湍流，像烟气
 *   星尘 dust    高频，极小而亮、短命、闪烁
 *   爆点 burst   仅节拍触发，极少、极亮、极短
 * 另有氛围尘埃 ambient 铺在频谱背后，只做空间感，不抢主体。
 *
 * 性能：状态全部放在预分配的并行 TypedArray 里，帧循环内零分配；
 * 死亡粒子用"与末尾交换"O(1) 回收，因此不需要对象池也不需要 GC。
 */

export type ParticleKind = 0 | 1 | 2 | 3 | 4

export const KIND = {
  ambient: 0 as ParticleKind,
  bass: 1 as ParticleKind,
  mid: 2 as ParticleKind,
  treble: 3 as ParticleKind,
  burst: 4 as ParticleKind
} as const

/** 频段划分：前 15% 是低频（鼓），后 25% 是高频（镲/泛音），中间是人声与乐器 */
const BASS_END = 0.15
const TREBLE_START = 0.75
/** 随机选型时三种主体粒子的权重，照配额来，免得某一种被配额卡死 */
const KIND_WEIGHT_BASS = 0.3
const KIND_WEIGHT_MID = 0.45
const KIND_WEIGHT_TREBLE = 0.28

/** 各类粒子的形状参数。生命曲线在 draw 里按 kind 分别处理，不在这里 */
interface KindShape {
  speedMin: number
  speedMax: number
  lifeMin: number
  lifeMax: number
  sizeMin: number
  sizeMax: number
  gravity: number
  spread: number
  /** 基础亮度系数 */
  lum: number
}

const SHAPES: Record<ParticleKind, KindShape> = {
  // 氛围尘埃：极慢、极暗、长命，铺空间感
  0: {
    speedMin: 3,
    speedMax: 12,
    lifeMin: 3.5,
    lifeMax: 7,
    sizeMin: 0.5,
    sizeMax: 1.2,
    gravity: -3,
    spread: 2.4,
    lum: 0.14
  },
  // 低频火花：大、快、短命
  1: {
    speedMin: 130,
    speedMax: 260,
    lifeMin: 0.28,
    lifeMax: 0.62,
    sizeMin: 1.7,
    sizeMax: 3.4,
    gravity: 110,
    spread: 1.0,
    lum: 1.15
  },
  // 中频余烬：中等、慢速上升
  2: {
    speedMin: 22,
    speedMax: 58,
    lifeMin: 1.2,
    lifeMax: 2.6,
    sizeMin: 0.8,
    sizeMax: 1.9,
    gravity: -34,
    spread: 0.7,
    lum: 0.7
  },
  // 高频星尘：极小、极亮、极短
  3: {
    speedMin: 70,
    speedMax: 170,
    lifeMin: 0.22,
    lifeMax: 0.5,
    sizeMin: 0.6,
    sizeMax: 1.4,
    gravity: 40,
    spread: 1.5,
    lum: 1.45
  },
  // 节拍爆点：很少、很亮、很短
  4: {
    speedMin: 180,
    speedMax: 340,
    lifeMin: 0.18,
    lifeMax: 0.34,
    sizeMin: 1.4,
    sizeMax: 3,
    gravity: 60,
    spread: 1.3,
    lum: 1.6
  }
}

export interface ParticleConfig {
  /** 同时存在的粒子上限（硬上限，超过就复用已死槽位） */
  max: number
  /** 柱高超过该值才发射 */
  threshold: number
  /** 发射速率倍率 */
  rate: number
  /*
   * 以下都是**全局倍率**，1 = 保持原样。
   *
   * 五类粒子各自的物理参数（速度/寿命/大小/重力…）是精心配平的，
   * 直接暴露绝对数值很容易被调成一团乱麻。
   * 用倍率既保留基准手感，又能自由拉伸。
   */
  /** 尺寸倍率 */
  sizeMul: number
  /** 速度倍率 */
  speedMul: number
  /** 寿命倍率 */
  lifeMul: number
  /** 扩散角倍率：越大越散 */
  spreadMul: number
  /** 重力倍率：1 原样，负值翻转为上浮 */
  gravityMul: number
  /** 亮度倍率 */
  lumMul: number
}

const DEFAULTS: ParticleConfig = {
  max: 640,
  threshold: 0.04,
  rate: 0.5,
  sizeMul: 1,
  speedMul: 1,
  lifeMul: 1,
  spreadMul: 1,
  gravityMul: 1,
  lumMul: 1
}

/** 每种粒子的颜色，由渲染层按配色算出后传入，保证与频谱同源 */
export interface ParticleColors {
  bass: string
  mid: string
  treble: string
  ambient: string
  burst: string
}

const FALLBACK_COLORS: ParticleColors = {
  bass: '#ff6b3d',
  mid: '#ffb03a',
  treble: '#eaffff',
  ambient: '#8899aa',
  burst: '#ffffff'
}

export class ParticleField {
  private readonly cfg: ParticleConfig = { ...DEFAULTS }
  private capacity = 0
  private alive = 0

  // 并行数组
  private px = new Float32Array(0)
  private py = new Float32Array(0)
  private vx = new Float32Array(0)
  private vy = new Float32Array(0)
  private life = new Float32Array(0)
  private maxLife = new Float32Array(0)
  private size = new Float32Array(0)
  /** 出生点，用于情绪回落时的回吸 */
  private ox = new Float32Array(0)
  private oy = new Float32Array(0)
  /** 相位，驱动湍流与闪烁，避免每帧取随机数 */
  private phase = new Float32Array(0)
  private kind = new Uint8Array(0)
  /** 出生时的能量，决定亮度上限 */
  private energy = new Float32Array(0)

  /** 每根柱的发射累计量 */
  private carry = new Float32Array(0)
  /** 发射起点轮转，避免左侧柱总是先抢光配额 */
  private rotate = 0

  // 当前音频指标
  private bass = 0
  private mid = 0
  private treble = 0
  private mood = 0
  private time = 0

  private colors: ParticleColors = FALLBACK_COLORS

  /** 画布尺寸，用于按射程淡出，避免粒子横穿整幅画面 */
  private boundsW = 0
  private boundsH = 0

  /** 每类粒子的配额占比。没有配额限制时，寿命最长的中频余烬会把池子占满，
   *  低频火花和高频星尘就再也抢不到名额 —— 表现成"只有一层粒子"。 */
  private readonly KIND_QUOTA: Record<ParticleKind, number> = {
    0: 0.22, // 氛围尘埃
    1: 0.3, // 低频火花
    2: 0.45, // 中频余烬
    3: 0.28, // 高频星尘
    4: 0.06 // 节拍爆点
  }

  /** 各类粒子当前存活数，用于配额判定 */
  private kindCount = new Uint32Array(5)

  /**
   * 给节拍爆点预留的槽位数。
   *
   * 持续发射会把池子填到上限，等 onset 到来时已经无处可放 ——
   * 表现成"有节拍但一个爆点都没有"。预留一小块只给爆点用。
   */
  private readonly burstReserve = 16

  /** 某一类是否还能再放一个 */
  private hasRoom(kind: ParticleKind): boolean {
    const totalLimit = kind === KIND.burst ? this.capacity : Math.max(0, this.capacity - this.burstReserve)
    if (this.alive >= totalLimit) return false
    const quota = Math.max(kind === KIND.burst ? 8 : 4, Math.floor(this.capacity * this.KIND_QUOTA[kind]))
    return this.kindCount[kind] < quota
  }

  constructor(config: Partial<ParticleConfig> = {}) {
    Object.assign(this.cfg, config)
    this.allocate(this.cfg.max)
  }

  get count(): number {
    return this.alive
  }

  get limit(): number {
    return this.capacity
  }

  setConfig(config: Partial<ParticleConfig>): void {
    Object.assign(this.cfg, config)
    // keep=true：拖动「粒子强度」会改上限，但不该把已经在飞的粒子全部清空
    if (config.max !== undefined && config.max !== this.capacity) this.allocate(config.max, true)
  }

  /**
   * 就地更新颜色，避免每帧新建对象。
   * 这个方法在渲染循环里每帧调用（60 次/秒），传对象字面量会持续制造垃圾。
   */
  setColors(colors: ParticleColors): void {
    const c = this.colors
    c.bass = colors.bass
    c.mid = colors.mid
    c.treble = colors.treble
    c.ambient = colors.ambient
    c.burst = colors.burst
  }

  /**
   * 每帧喂入音频指标。
   *
   * 这些值不只影响"发射多少"，还会在 step() 里持续作用于**已存在的粒子**，
   * 让整片粒子随音乐呼吸，而不是只在出生那一刻受一次影响。
   */
  setBands(bass: number, mid: number, treble: number, mood: number): void {
    this.bass = clamp01(bass)
    this.mid = clamp01(mid)
    this.treble = clamp01(treble)
    this.mood = clamp01(mood)
  }

  /**
   * 重建并行数组。
   *
   * keep=true 时把还活着的粒子搬到新数组里 —— 改设置不该让画面里的粒子瞬间清零，
   * 那看起来像"粒子被关掉了"，而用户只是拖了一下强度滑块。
   */
  private allocate(max: number, keep = false): void {
    const n = Math.max(0, Math.floor(max))
    const keepCount = keep ? Math.min(this.alive, n) : 0
    const old = {
      px: this.px,
      py: this.py,
      vx: this.vx,
      vy: this.vy,
      life: this.life,
      maxLife: this.maxLife,
      size: this.size,
      ox: this.ox,
      oy: this.oy,
      phase: this.phase,
      kind: this.kind,
      energy: this.energy
    }
    this.capacity = n
    this.px = new Float32Array(n)
    this.py = new Float32Array(n)
    this.vx = new Float32Array(n)
    this.vy = new Float32Array(n)
    this.life = new Float32Array(n)
    this.maxLife = new Float32Array(n)
    this.size = new Float32Array(n)
    this.ox = new Float32Array(n)
    this.oy = new Float32Array(n)
    this.phase = new Float32Array(n)
    this.kind = new Uint8Array(n)
    this.energy = new Float32Array(n)
    if (this.carry.length < n) this.carry = new Float32Array(n)
    this.kindCount.fill(0)
    this.alive = keepCount
    if (keepCount === 0) return
    this.px.set(old.px.subarray(0, keepCount))
    this.py.set(old.py.subarray(0, keepCount))
    this.vx.set(old.vx.subarray(0, keepCount))
    this.vy.set(old.vy.subarray(0, keepCount))
    this.life.set(old.life.subarray(0, keepCount))
    this.maxLife.set(old.maxLife.subarray(0, keepCount))
    this.size.set(old.size.subarray(0, keepCount))
    this.ox.set(old.ox.subarray(0, keepCount))
    this.oy.set(old.oy.subarray(0, keepCount))
    this.phase.set(old.phase.subarray(0, keepCount))
    this.kind.set(old.kind.subarray(0, keepCount))
    this.energy.set(old.energy.subarray(0, keepCount))
    // 配额计数必须按搬过来的粒子重算，否则新粒子会被旧计数挡住
    for (let i = 0; i < keepCount; i++) this.kindCount[this.kind[i]]++
  }

  /**
   * 柔光贴图：按颜色缓存一张 64×64 的径向渐变。
   *
   * 硬边圆点叠在一起是"一堆小圆"，换成中心亮、边缘化开的贴图后，
   * 粒子之间会互相晕染，才像光而不是像沙。颜色只在配色变化时变，
   * 所以缓存命中率很高；超过上限就整体清空重建，避免无限增长。
   */
  private readonly sprites = new Map<string, HTMLCanvasElement>()

  private softSprite(color: string): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null
    const cached = this.sprites.get(color)
    if (cached) return cached
    const size = 64
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    g.addColorStop(0, rgbaOf(color, 1))
    g.addColorStop(0.3, rgbaOf(color, 0.5))
    g.addColorStop(0.65, rgbaOf(color, 0.14))
    g.addColorStop(1, rgbaOf(color, 0))
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
    if (this.sprites.size >= 16) this.sprites.clear()
    this.sprites.set(color, canvas)
    return canvas
  }

  /**
   * 画一圈柔光。
   *
   * 优先用贴图（中心亮、边缘化开）；没有 DOM 的环境（单测）退回硬边圆，
   * 粒子系统因此在无画布环境里依然可测。
   */
  private halo(
    ctx: CanvasRenderingContext2D,
    color: string,
    x: number,
    y: number,
    r: number,
    alpha: number
  ): void {
    const sprite = this.softSprite(color)
    ctx.globalAlpha = alpha
    if (sprite) {
      ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2)
      return
    }
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, r * 0.6, 0, 6.283185307179586)
    ctx.fill()
  }

  // ── 发射 ────────────────────────────────────────────────────────────

  /**
   * 柱状形态发射：每根柱的端点按能量发射粒子，**种类随机**。
   *
   * 发射量用**连续能量**而不是固定值：小声几乎不出粒子，
   * 中等音量持续冒，高潮重拍大量喷发 —— 没有"开/关"的机械感。
   */
  emitBars(
    x: Float32Array,
    half: Float32Array,
    count: number,
    maxHalf: number,
    centerY: number,
    barWidth: number,
    dt: number,
    rand: () => number,
    /** 是否上下对称；关闭后只从上半部分发射 */
    mirrored: boolean,
    /** 声波线形态用：粒子沿曲线切向甩出 */
    tangent?: { slope: Float32Array }
  ): void {
    const { threshold, rate } = this.cfg
    const n = Math.min(count, half.length)
    const scale = maxHalf > 0 ? maxHalf : 1
    const start = this.rotate
    this.rotate = n > 0 ? (this.rotate + 7) % n : 0
    // 高潮时给每根柱更高的单帧配额，低潮时收紧，避免均匀撒点
    const perBar = 1 + Math.round(this.mood * 2)

    for (let k = 0; k < n; k++) {
      const i = (start + k) % n
      const h = half[i]
      if (h <= 0) {
        this.carry[i] = 0
        continue
      }
      const level = h / scale
      if (level < threshold) {
        this.carry[i] = 0
        continue
      }
      const band = this.bandOf(i, n)
      // 高频段更细碎，需要更密的发射；低频段少而重。
      // 粒子种类已经改成随机（见 randomKind），这里只保留「位置决定密度」。
      const bandRate = band === KIND.treble ? 2.4 : band === KIND.mid ? 0.9 : 1.1
      // 连续能量：level 直接进入发射量，而不是只看它是否越过阈值
      this.carry[i] += rate * bandRate * (0.25 + level * 2.2) * (0.4 + this.mood * 0.6) * dt * 60

      let budget = perBar
      while (this.carry[i] >= 1 && budget > 0) {
        this.carry[i] -= 1
        budget--
        const cx = x[i] + barWidth * 0.5
        const kind = this.randomKind(rand)
        // 上端发射；下端镜像，让画面上下都有呼应
        this.spawn(cx, centerY - h, 0, -1, level, kind, rand, tangent ? tangent.slope[i] : 0)
        if (mirrored && h > 6) {
          this.spawn(
            cx,
            centerY + h,
            0,
            1,
            level,
            this.randomKind(rand),
            rand,
            tangent ? -tangent.slope[i] : 0
          )
        }
      }
      if (this.carry[i] > 1) this.carry[i] = 1
    }
  }

  /**
   * 环形/螺旋形态：按每根柱的实际屏幕位置和朝外方向发射。
   * 低频向离心方向扩张，与柱状形态的"上下"不同。
   */
  emitRadialBars(
    px: Float32Array,
    py: Float32Array,
    dx: Float32Array,
    dy: Float32Array,
    levels: Float32Array,
    count: number,
    dt: number,
    rand: () => number
  ): void {
    const { threshold, rate } = this.cfg
    const n = Math.min(count, levels.length)
    const start = this.rotate
    this.rotate = n > 0 ? (this.rotate + 7) % n : 0
    const perBar = 1 + Math.round(this.mood * 2)

    for (let k = 0; k < n; k++) {
      const i = (start + k) % n
      const level = levels[i]
      if (level < threshold) {
        this.carry[i] = 0
        continue
      }
      const band = this.bandOf(i, n)
      const bandRate = band === KIND.treble ? 2.4 : band === KIND.mid ? 0.9 : 1.1
      this.carry[i] += rate * bandRate * (0.25 + level * 2.2) * (0.4 + this.mood * 0.6) * dt * 60
      let budget = perBar
      while (this.carry[i] >= 1 && budget > 0) {
        this.carry[i] -= 1
        budget--
        this.spawn(px[i], py[i], dx[i], dy[i], level, this.randomKind(rand), rand, 0)
      }
      if (this.carry[i] > 1) this.carry[i] = 1
    }
  }

  /**
   * 节拍爆点：只在 onset 触发，数量极少、亮度极高。
   * 沿整条频谱里能量最高的几根柱爆开，做视觉重音而不是满屏爆炸。
   */
  emitBurst(
    x: Float32Array,
    half: Float32Array,
    count: number,
    maxHalf: number,
    centerY: number,
    barWidth: number,
    rand: () => number,
    strength: number
  ): void {
    const n = Math.min(count, half.length)
    if (n === 0) return
    const scale = maxHalf > 0 ? maxHalf : 1

    // 从全频段里挑能量最高的几根柱，而不是纯随机。
    // 纯随机会挑到几乎没能量的柱子，然后被下面的阈值全部滤掉 ——
    // 表现成"有节拍但一个爆点都没有"。
    // 这里做一次小范围选择：候选只有 picks 根，开销可以忽略。
    const top: number[] = []
    const picks = Math.min(6, 2 + Math.round(strength * 4))
    for (let k = 0; k < picks; k++) {
      let best = -1
      let bestLevel = -1
      for (let i = 0; i < n; i++) {
        if (top.includes(i)) continue
        const lv = half[i] / scale
        if (lv > bestLevel) {
          bestLevel = lv
          best = i
        }
      }
      if (best < 0) break
      top.push(best)
      // 阈值降到 3%：只要有能量就该有重音，太严会让爆点彻底消失
      if (bestLevel < 0.03) continue
      const cx = x[best] + barWidth * 0.5
      this.spawn(cx, centerY - half[best], 0, -1, bestLevel, KIND.burst, rand, 0)
      if (half[best] > 8) this.spawn(cx, centerY + half[best], 0, 1, bestLevel, KIND.burst, rand, 0)
    }
  }

  /**
   * 氛围尘埃：低频次、随机位置的暗粒子，铺在频谱背后只做空间感。
   * 数量跟着 mood 走，安静时不至于完全没有空气感。
   */
  emitAmbient(width: number, height: number, dt: number, rand: () => number): void {
    if (width <= 0 || height <= 0) return
    // 每帧期望发射量：约 18 个/秒，随 mood 轻微上调
    const want = (10 + this.mood * 14) * dt
    this.ambientCarry += want
    while (this.ambientCarry >= 1) {
      this.ambientCarry -= 1
      this.spawn(rand() * width, height * (0.15 + rand() * 0.7), 0, -1, 0.3, KIND.ambient, rand, 0)
    }
  }

  private ambientCarry = 0

  /** 按柱序号判断所属频段（只用来决定发射密度，种类由 randomKind 掷骰子） */
  private bandOf(index: number, count: number): ParticleKind {
    const t = count > 1 ? index / (count - 1) : 0
    if (t < BASS_END) return KIND.bass
    if (t > TREBLE_START) return KIND.treble
    return KIND.mid
  }

  /**
   * 随机挑一种主体粒子：低频火花 / 中频余烬 / 高频星尘。
   *
   * 早先种类是按柱所在频段锁定的（低频柱只出火花、高频柱只出星尘），
   * 画面因此被切成三段颜色；现在任何频段都可能冒出任何一种粒子，
   * 颜色与位置不再绑定。权重照配额来，免得某一种被配额卡死。
   */
  private randomKind(rand: () => number): ParticleKind {
    const r = rand() * (KIND_WEIGHT_BASS + KIND_WEIGHT_MID + KIND_WEIGHT_TREBLE)
    if (r < KIND_WEIGHT_BASS) return KIND.bass
    if (r < KIND_WEIGHT_BASS + KIND_WEIGHT_MID) return KIND.mid
    return KIND.treble
  }

  /** 生成一个粒子；池满时直接丢弃（硬上限，不允许无限增长） */
  private spawn(
    x: number,
    y: number,
    dirX: number,
    dirY: number,
    level: number,
    kind: ParticleKind,
    rand: () => number,
    tangent: number
  ): void {
    if (!this.hasRoom(kind)) return
    const s = SHAPES[kind]
    const cfg = this.cfg
    const i = this.alive++
    this.kindCount[kind]++
    const jitter = kind === KIND.ambient ? 0 : 5
    this.px[i] = x + (rand() - 0.5) * jitter
    this.py[i] = y + (rand() - 0.5) * jitter
    this.ox[i] = x
    this.oy[i] = y
    this.phase[i] = rand() * Math.PI * 2
    this.kind[i] = kind
    this.energy[i] = level

    // 方向：给定方向 + 切向偏移 + 随机扇形
    const spread = (rand() - 0.5) * s.spread * cfg.spreadMul
    const len = Math.hypot(dirX, dirY) || 1
    const nx = dirX / len
    const ny = dirY / len
    // 切向：把法向旋转 90°，让声波线形态的粒子沿曲线甩出去
    const tx = -ny * tangent
    const ty = nx * tangent

    /*
     * 射程分层：让一部分粒子飞得更远，形成纵深。
     *
     * 全部粒子速度落在同一个窄区间时，画面只有"一团短毛"，没有远近层次。
     * 这里对所有主体粒子（低频/中频/高频/爆点）都给远射机会，
     * 让每一段频段都有"飞出去"的粒子，而不是只有低频有。
     *
     * 但远射必须配合下面的**射程淡出**：不设边界的话，一个火花能从最左
     * 飞到最右，整幅画面到处是粒子，反而和频段脱钩了。
     */
    const longRange = kind !== KIND.ambient && rand() < 0.22
    const reach = longRange ? 1.5 + rand() * 0.9 : 1
    const speed = (s.speedMin + rand() * (s.speedMax - s.speedMin)) * reach * cfg.speedMul
    const cos = Math.cos(spread)
    const sin = Math.sin(spread)
    this.vx[i] = (nx * cos - ny * sin) * speed + tx * speed * 0.6
    this.vy[i] = (nx * sin + ny * cos) * speed + ty * speed * 0.6

    const life = Math.max(
      0.05,
      (s.lifeMin + rand() * (s.lifeMax - s.lifeMin)) * (longRange ? 1.2 : 1) * cfg.lifeMul
    )
    this.life[i] = life
    this.maxLife[i] = life
    this.size[i] = (s.sizeMin + rand() * (s.sizeMax - s.sizeMin)) * cfg.sizeMul
  }

  // ── 物理 ────────────────────────────────────────────────────────────

  /**
   * 推进物理。每一帧都把当前音频指标作用到**全部存活粒子**上：
   * 低频斥力、中频湍流、情绪回吸。
   */
  step(dt: number): void {
    this.time += dt
    const damp = 1 - Math.min(1, dt * 1.6)
    // 低频斥力：能量越高，把粒子整体往外推得越远，形成画面呼吸
    const push = this.bass * this.bass * 340
    // 中频湍流：用确定性的正弦噪声，比每帧取随机数平滑，也省开销
    const turb = this.mid * 190
    // 情绪回落时向出生点回吸，让粒子"收"回频谱上
    const recall = this.mood < 0.22 ? (0.22 - this.mood) * 5 : 0
    const t = this.time

    let i = 0
    while (i < this.alive) {
      this.life[i] -= dt
      if (this.life[i] <= 0) {
        this.swapRemove(i)
        continue
      }
      const kind = this.kind[i] as ParticleKind

      // 低频斥力不作用于氛围尘埃：它该是静止的背景层
      if (push > 1 && kind !== KIND.ambient) {
        const dx = this.px[i] - this.cx
        const dy = this.py[i] - this.cy
        const d = Math.hypot(dx, dy) || 1
        this.vx[i] += (dx / d) * push * dt
        this.vy[i] += (dy / d) * push * dt
      }

      if (turb > 1 && (kind === KIND.mid || kind === KIND.treble)) {
        const ph = this.phase[i]
        // 两个不同频率的正弦叠加，避免所有粒子步调一致
        this.vx[i] += Math.sin(t * 7.3 + ph) * turb * dt
        this.vy[i] += Math.cos(t * 5.1 + ph * 1.7) * turb * dt
      }

      if (recall > 0 && kind !== KIND.ambient) {
        const dx = this.ox[i] - this.px[i]
        const dy = this.oy[i] - this.py[i]
        this.vx[i] += dx * recall * dt
        this.vy[i] += dy * recall * dt
      }

      this.vy[i] += SHAPES[kind].gravity * this.cfg.gravityMul * dt
      this.vx[i] *= damp
      this.vy[i] *= damp
      this.px[i] += this.vx[i] * dt
      this.py[i] += this.vy[i] * dt
      i++
    }
  }

  /** 画面中心，低频斥力从这里向外 */
  private cx = 0
  private cy = 0

  /** 由渲染层每帧同步画布尺寸，用于计算射程淡出 */
  setBounds(width: number, height: number): void {
    this.boundsW = width
    this.boundsH = height
  }

  setCenter(cx: number, cy: number): void {
    this.cx = cx
    this.cy = cy
  }

  private swapRemove(i: number): void {
    const last = --this.alive
    this.kindCount[this.kind[i]]--
    if (i === last) return
    this.px[i] = this.px[last]
    this.py[i] = this.py[last]
    this.vx[i] = this.vx[last]
    this.vy[i] = this.vy[last]
    this.life[i] = this.life[last]
    this.maxLife[i] = this.maxLife[last]
    this.size[i] = this.size[last]
    this.ox[i] = this.ox[last]
    this.oy[i] = this.oy[last]
    this.phase[i] = this.phase[last]
    this.kind[i] = this.kind[last]
    this.energy[i] = this.energy[last]
  }

  // ── 绘制 ────────────────────────────────────────────────────────────

  /**
   * 底层：氛围尘埃。画在频谱之前，只提供空间纵深。
   */
  drawAmbient(ctx: CanvasRenderingContext2D): void {
    if (this.alive === 0) return
    const color = this.colors.ambient
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (let i = 0; i < this.alive; i++) {
      if (this.kind[i] !== KIND.ambient) continue
      const t = this.life[i] / this.maxLife[i]
      // 氛围尘埃：缓慢淡入淡出，中段最亮
      const alpha = Math.sin(t * Math.PI) * 0.16 * (0.5 + this.mood * 0.5)
      if (alpha < 0.01) continue
      this.halo(ctx, color, this.px[i], this.py[i], this.size[i] * 2.4, alpha)
    }
    ctx.restore()
  }

  /**
   * 中上层：频段主粒子与节拍爆点。画在频谱之后。
   *
   * 每类粒子有自己的生命周期曲线，不是统一的线性淡出：
   *   火花/爆点（爆发型）：起手最亮，二次方快速衰减
   *   余烬（持续型）：淡入 → 维持 → 淡出，像烟气升腾
   *   星尘（瞬态型）：三次方快速消失，防止光点堆积显脏
   */
  drawMain(ctx: CanvasRenderingContext2D): void {
    if (this.alive === 0) return
    const c = this.colors
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (let i = 0; i < this.alive; i++) {
      const kind = this.kind[i] as ParticleKind
      if (kind === KIND.ambient) continue
      const t = this.life[i] / this.maxLife[i]
      const shape = SHAPES[kind]
      let alpha: number
      let scale: number
      if (kind === KIND.mid) {
        // 持续型：淡入 25%、维持、后 35% 平缓淡出
        alpha = Math.sin(Math.min(1, t / 0.65) * Math.PI * 0.5) * Math.min(1, t / 0.35)
        scale = 0.65 + t * 0.45
      } else if (kind === KIND.treble) {
        alpha = t * t * t
        scale = 0.6 + t * 0.5
      } else if (kind === KIND.burst) {
        alpha = t * t
        scale = 0.8 + (1 - t) * 1.4
      } else {
        // 低频火花：起手最亮，快速衰减
        alpha = t * t
        scale = 0.7 + t * 0.6
      }
      // 射程淡出：离出生点越远越淡，保证远射粒子不会横穿整幅画面。
      // 边界按画布短边取，横屏下也不会让粒子飞成大半个屏幕。
      if (this.boundsW > 0) {
        const dx = this.px[i] - this.ox[i]
        const dy = this.py[i] - this.oy[i]
        const dist = Math.sqrt(dx * dx + dy * dy)
        const limit = Math.min(this.boundsW, this.boundsH) * 0.55
        if (dist > limit) {
          const fade = 1 - Math.min(1, (dist - limit) / (limit * 0.6))
          alpha *= Math.max(0, fade)
        }
      }

      // 贴边渐隐：画布边界不是"物理边界"，粒子撞上去被硬裁会像突然消失。
      // 在离四边最后一段距离内逐渐变淡，看起来是自然消散。
      if (this.boundsW > 0) {
        const margin = Math.min(140, Math.min(this.boundsW, this.boundsH) * 0.14)
        const edge = Math.min(this.px[i], this.boundsW - this.px[i], this.py[i], this.boundsH - this.py[i])
        if (edge < margin) alpha *= Math.max(0, edge / margin)
      }

      // 高频闪烁：亮度跟随高频能量做正弦调制，像星光按泛音明灭
      if (kind === KIND.treble) {
        const flick = 0.55 + 0.45 * Math.sin(this.time * 26 + this.phase[i] * 3)
        alpha *= flick * (0.45 + this.treble * 0.85)
      } else {
        alpha *= shape.lum * this.cfg.lumMul
      }
      const s = this.size[i] * scale
      if (s < 0.2 || alpha < 0.012) continue

      switch (kind) {
        case KIND.bass:
          ctx.fillStyle = c.bass
          break
        case KIND.mid:
          ctx.fillStyle = c.mid
          break
        case KIND.treble:
          ctx.fillStyle = c.treble
          break
        default:
          ctx.fillStyle = c.burst
          break
      }

      // 每类粒子有各自的形状，而不是统一的圆点：
      //   余烬 / 火花拖尾 / 星尘十字 / 爆点星芒
      // 形状差异让"低频大面积、高频细碎"在观感上真正区分开。
      if (kind === KIND.mid) {
        // 余烬：细长火粒 + 柔和外晕 + 沿速度方向的短拖尾。
        // 只画椭圆时中频看着像"安静的圆点"，和低频火花、高频星尘拉不开差别；
        // 加一条短尾就有了"被气流拉长"的感觉。
        const sp = Math.hypot(this.vx[i], this.vy[i]) || 1
        const tail = Math.min(16, sp * 0.16) * t
        const ux = this.vx[i] / sp
        const uy = this.vy[i] / sp
        // 外晕用柔光贴图：余烬本来就是"一团慢慢化开的热气"
        this.halo(ctx, c.mid, this.px[i], this.py[i], s * 3.4, alpha * 0.5)
        ctx.globalAlpha = alpha * 0.45
        ctx.strokeStyle = c.mid
        ctx.lineWidth = Math.max(0.8, s * 0.7)
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(this.px[i] - ux * tail, this.py[i] - uy * tail)
        ctx.lineTo(this.px[i], this.py[i])
        ctx.stroke()
        ctx.globalAlpha = alpha
        ctx.fillStyle = c.mid
        ctx.beginPath()
        ctx.ellipse(this.px[i], this.py[i], s * 0.62, s * 1.45, 0, 0, 6.283185307179586)
        ctx.fill()
      } else if (kind === KIND.bass) {
        // 火花：沿速度方向拉出一条拖尾，头部是亮点。
        // 拖尾长度跟速度走，飞得越远划痕越长，射程差异一眼可见。
        const sp = Math.hypot(this.vx[i], this.vy[i]) || 1
        const tail = Math.min(26, sp * 0.07) * t
        const ux = this.vx[i] / sp
        const uy = this.vy[i] / sp
        ctx.globalAlpha = alpha * 0.5
        ctx.strokeStyle = c.bass
        ctx.lineWidth = Math.max(0.9, s * 0.9)
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(this.px[i] - ux * tail, this.py[i] - uy * tail)
        ctx.lineTo(this.px[i], this.py[i])
        ctx.stroke()
        ctx.globalAlpha = alpha
        ctx.fillStyle = c.bass
        ctx.beginPath()
        ctx.arc(this.px[i], this.py[i], s * 0.85, 0, 6.283185307179586)
        ctx.fill()
        // 火花头部也带一圈柔光：硬边亮点在深色底上像"贴上去的"，晕开才像在发光
        this.halo(ctx, c.bass, this.px[i], this.py[i], s * 2.6, alpha * 0.45)
      } else if (kind === KIND.treble) {
        // 星尘：四芒星。两条交叉细线 + 中心亮点，像闪烁的星尖
        this.halo(ctx, c.treble, this.px[i], this.py[i], s * 2.2, alpha * 0.5)
        const r2 = s * 2.1
        ctx.globalAlpha = alpha * 0.9
        ctx.strokeStyle = c.treble
        ctx.lineWidth = Math.max(0.6, s * 0.5)
        ctx.beginPath()
        ctx.moveTo(this.px[i] - r2, this.py[i])
        ctx.lineTo(this.px[i] + r2, this.py[i])
        ctx.moveTo(this.px[i], this.py[i] - r2)
        ctx.lineTo(this.px[i], this.py[i] + r2)
        ctx.stroke()
        ctx.globalAlpha = alpha
        ctx.fillStyle = c.treble
        ctx.beginPath()
        ctx.arc(this.px[i], this.py[i], s * 0.75, 0, 6.283185307179586)
        ctx.fill()
      } else {
        // 爆点：星芒。六道射线 + 实心核，是整幅画面里最亮的重音
        this.halo(ctx, c.burst, this.px[i], this.py[i], s * 3.2, alpha * 0.6)
        const rays = 6
        const outer = s * 3
        ctx.globalAlpha = alpha * 0.85
        ctx.strokeStyle = c.burst
        ctx.lineWidth = Math.max(0.9, s * 0.55)
        ctx.beginPath()
        for (let k = 0; k < rays; k++) {
          const ang = (k / rays) * Math.PI * 2 + this.phase[i]
          ctx.moveTo(this.px[i], this.py[i])
          ctx.lineTo(this.px[i] + Math.cos(ang) * outer, this.py[i] + Math.sin(ang) * outer)
        }
        ctx.stroke()
        ctx.globalAlpha = alpha
        ctx.fillStyle = c.burst
        ctx.beginPath()
        ctx.arc(this.px[i], this.py[i], s * 1.1, 0, 6.283185307179586)
        ctx.fill()
      }
    }
    ctx.restore()
  }

  clear(): void {
    this.alive = 0
    this.kindCount.fill(0)
    this.carry.fill(0)
    this.ambientCarry = 0
  }

  /** 测试用：读取某粒子状态 */
  peek(i: number): {
    x: number
    y: number
    vx: number
    vy: number
    life: number
    maxLife: number
    kind: number
    /** 出生点，用于验证回吸 */
    originX: number
    originY: number
  } {
    return {
      x: this.px[i],
      y: this.py[i],
      vx: this.vx[i],
      vy: this.vy[i],
      life: this.life[i],
      maxLife: this.maxLife[i],
      kind: this.kind[i],
      originX: this.ox[i],
      originY: this.oy[i]
    }
  }

  /** 统计某一类粒子的数量，便于验证分频段逻辑 */
  countKind(kind: ParticleKind): number {
    let n = 0
    for (let i = 0; i < this.alive; i++) if (this.kind[i] === kind) n++
    return n
  }

  /** 各类粒子的存活数量快照，供调试日志确认分频段是否真的生效 */
  kindCounts(): { ambient: number; bass: number; mid: number; treble: number; burst: number } {
    const out = { ambient: 0, bass: 0, mid: 0, treble: 0, burst: 0 }
    for (let i = 0; i < this.alive; i++) {
      switch (this.kind[i]) {
        case KIND.ambient:
          out.ambient++
          break
        case KIND.bass:
          out.bass++
          break
        case KIND.mid:
          out.mid++
          break
        case KIND.treble:
          out.treble++
          break
        default:
          out.burst++
          break
      }
    }
    return out
  }
}

function clamp01(v: number): number {
  return v < 0 ? 0 : Math.min(v, 1)
}

/** #rrggbb → rgba(...)，柔光贴图用 */
function rgbaOf(hex: string, alpha: number): string {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex)
  if (!m) return `rgba(255, 255, 255, ${alpha})`
  const v = parseInt(m[1], 16)
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${alpha})`
}
