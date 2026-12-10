import { useEffect, useRef } from 'react'
import type { LyricsPayload } from '../../shared/ipc'
import { findCurrentLine } from '../../shared/lyrics/lrc'
import type { LyricsSettings } from '../../shared/settings'
import { driftColor } from './lyricsColor'
import { usePlaybackClock } from './usePlaybackClock'

interface LyricsCanvasProps {
  payload: LyricsPayload
  settings: LyricsSettings
}

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  maxLife: number
  size: number
}

/** 消散动画总时长（秒） */
const DISSOLVE_SECONDS = 0.95
/** 采样步长：每隔几个像素取一个粒子 */
const SAMPLE_STEP = 3
/** 最后一行歌词的默认持续时长，用于没有下一行时的卡拉OK进度 */
const LAST_LINE_MS = 4000
const DEFAULT_FONT = '"Microsoft YaHei", "PingFang SC", system-ui, sans-serif'

/** 上下文行的两个方向；提为常量，柱循环里每帧新建数组就是白分配 */
const CONTEXT_DIRS = [-1, 1] as const

/** 按设置拼出 canvas font 字符串；按「设置对象 × 字号」缓存，帧内不再拼字符串 */
let fontMemoSettings: LyricsSettings | null = null
const fontMemo = new Map<number, string>()
function fontOf(s: LyricsSettings, size: number): string {
  if (s !== fontMemoSettings) {
    fontMemoSettings = s
    fontMemo.clear()
  }
  const hit = fontMemo.get(size)
  if (hit !== undefined) return hit
  const family = s.fontFamily.trim() || DEFAULT_FONT
  const font = `${s.fontWeight} ${size}px ${family}`
  fontMemo.set(size, font)
  return font
}

/** 布局结果按「设置对象 × 画布尺寸」缓存：它每帧都一样，重算只是白分配一个对象 */
let layoutMemoSettings: LyricsSettings | null = null
let layoutMemoW = -1
let layoutMemoH = -1
let layoutMemo: ReturnType<typeof lyricLayout> | null = null
function cachedLayout(s: LyricsSettings, w: number, h: number): ReturnType<typeof lyricLayout> {
  if (s === layoutMemoSettings && w === layoutMemoW && h === layoutMemoH && layoutMemo) return layoutMemo
  layoutMemoSettings = s
  layoutMemoW = w
  layoutMemoH = h
  layoutMemo = lyricLayout(s, w, h)
  return layoutMemo
}

/**
 * 应用字符间距。
 *
 * canvas 的 letterSpacing 依赖较新的 Chromium；不支持时静默保持默认字距，
 * 而不是让整块文字消失。
 */
function applySpacing(ctx: CanvasRenderingContext2D, spacing: number): void {
  const target = ctx as CanvasRenderingContext2D & { letterSpacing?: string }
  try {
    target.letterSpacing = `${spacing}px`
  } catch {
    // 忽略：老版本不支持
  }
}

/**
 * 歌词渲染。
 *
 * 设计要点（参考主流播放器的做法）：
 *
 * 1. **多行上下文**：只画当前行时用户看不到下一句，观感像字幕而非歌词。
 *    这里同时画出前后各 N 行，按距离做阶梯渐隐。
 * 2. **逐字高亮**：LRC 只有行级时间，按该行持续时长在字符间均分推进，
 *    视觉上跟得上节奏（做不到精确到字，但比死板的高亮自然）。
 * 3. **消散转场**：切句时旧文字碎成粒子飘散，比硬切更有质感。
 *
 * 全部绘制在 canvas 上：文字要拆成上百个粒子各自运动，CSS 做不到；
 * 而逐字符建 DOM 节点会带来大量布局开销。
 */
export function LyricsCanvas({ payload, settings }: LyricsCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const particles = useRef<Particle[]>([])
  const currentText = useRef('')
  /**
   * 歌名必须走 ref：帧循环的 effect 依赖留空，
   * 闭包里的 payload 会停在建立 effect 那一刻，
   * 于是出现「歌词实时更新、歌名不更新」这种看起来矛盾的现象。
   */
  const titleRef = useRef({ title: '', artist: '' })
  /** 设置同样走 ref：否则拖滑块要重启 rAF 才生效 */
  const settingsRef = useRef(settings)
  const textChangedAt = useRef(0)
  const rafRef = useRef(0)
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 })

  const clock = usePlaybackClock(payload.positionMs, payload.status, payload.title, payload.active)
  titleRef.current = { title: payload.title ?? '', artist: payload.artist ?? '' }
  settingsRef.current = settings

  /**
   * 实时时钟镜像。
   *
   * 只在时钟**数值变化**时重置基准：如果每帧重置，
   * 就会拿「旧的已知时间 + 新的起点」，实时时钟往回跳，行号在边界抖动。
   */
  const clockRef = useRef({ value: 0, at: 0 })
  const linesRef = useRef(payload.lines)
  const payloadStatusRef = useRef(payload.status)
  const payloadActiveRef = useRef(payload.active)
  const payloadOffsetRef = useRef(payload.offsetMs ?? 0)
  const lineIndexRef = useRef(-1)
  /** 帧循环是否该继续：歌词关掉或没有播放时整条循环都停掉，不白跑 60fps */
  const shouldRunRef = useRef(false)
  const drawRef = useRef<(() => void) | null>(null)

  shouldRunRef.current = settings.enabled && payload.active
  if (clock !== clockRef.current.value) {
    clockRef.current = { value: clock, at: performance.now() }
  } else if (clockRef.current.at === 0) {
    clockRef.current = { value: clock, at: performance.now() }
  }
  linesRef.current = payload.lines
  payloadStatusRef.current = payload.status
  payloadActiveRef.current = payload.active
  payloadOffsetRef.current = payload.offsetMs ?? 0

  /**
   * 把旧文字拆成粒子。
   *
   * 做法：先画到离屏 canvas，再按步长采样非透明像素，逐点生成粒子。
   * 这样任何字体、任何字形都能正确「碎开」，不用手工知道笔画位置。
   */
  const dissolveText = (text: string): void => {
    const { w, h, dpr } = sizeRef.current
    if (!text || w <= 0 || h <= 0) return
    const s = settingsRef.current
    const off = document.createElement('canvas')
    off.width = Math.max(1, Math.floor(w * dpr))
    off.height = Math.max(1, Math.floor(h * dpr))
    const octx = off.getContext('2d')
    if (!octx) return
    octx.scale(dpr, dpr)

    const lay = lyricLayout(s, w, h)
    applySpacing(octx, s.letterSpacing)
    octx.font = fontOf(s, s.fontSize * s.activeScale)
    octx.textAlign = lay.align
    octx.textBaseline = 'middle'
    octx.fillStyle = '#ffffff'
    octx.fillText(text, lay.x, lay.lyricY, lay.maxWidth)

    const img = octx.getImageData(0, 0, off.width, off.height)
    const data = img.data
    const collected: Particle[] = []
    const step = Math.max(1, Math.floor(SAMPLE_STEP * dpr))
    for (let y = 0; y < off.height; y += step) {
      for (let x = 0; x < off.width; x += step) {
        const alpha = data[(y * off.width + x) * 4 + 3]
        if (alpha < 40) continue
        collected.push({
          x: x / dpr,
          y: y / dpr,
          vx: (Math.random() - 0.5) * 34,
          vy: -12 - Math.random() * 30,
          life: DISSOLVE_SECONDS,
          maxLife: DISSOLVE_SECONDS,
          size: 0.7 + Math.random() * 1.5
        })
      }
    }
    // 上限保护：极长的一句可能采样出上万个粒子
    if (collected.length > 900) {
      const ratio = collected.length / 900
      particles.current = collected.filter((_, i) => i % Math.ceil(ratio) === 0)
    } else {
      particles.current = collected
    }
  }

  // 画布尺寸跟随窗口
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const resize = (): void => {
      const dpr = window.devicePixelRatio || 1
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      canvas.width = Math.max(1, Math.floor(w * dpr))
      canvas.height = Math.max(1, Math.floor(h * dpr))
      sizeRef.current = { w, h, dpr }
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  /*
   * 渲染循环。依赖故意留空：所有会变的东西都走 ref，
   * 把 settings 加进依赖会让每次拖滑块都重启 rAF，造成可见卡顿。
   */
  // biome-ignore lint/correctness/useExhaustiveDependencies: 循环只读 ref，不需要重挂
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let last = performance.now() / 1000
    const draw = (): void => {
      const nowSec = performance.now() / 1000
      const dt = Math.min(0.05, nowSec - last)
      last = nowSec

      const s = settingsRef.current
      const linesNow = linesRef.current

      /*
       * 逐帧判定当前行。
       *
       * 时钟 = 最后一次已知值 + 之后流逝的时间（仅播放态外推，
       * 暂停时停在最后已知值，避免暂停后歌词继续往前走）。
       */
      let progress = 0
      if (linesNow && linesNow.length > 0) {
        const base = clockRef.current
        const playing = payloadStatusRef.current === 'Playing'
        const live = playing ? base.value + (performance.now() - base.at) : base.value
        const at = live + payloadOffsetRef.current
        const idx = findCurrentLine(linesNow, at)
        if (idx !== lineIndexRef.current) {
          lineIndexRef.current = idx
          const previous = currentText.current
          const next = idx >= 0 ? linesNow[idx].text : ''
          currentText.current = next
          textChangedAt.current = nowSec
          if (s.dissolve && previous && previous !== next) dissolveText(previous)
        }
        // 卡拉OK 进度：有逐字时间轴就按字推，没有才按整行时长均分
        if (idx >= 0) {
          const line = linesNow[idx]
          const start = line.time
          const end = idx + 1 < linesNow.length ? linesNow[idx + 1].time : start + LAST_LINE_MS
          const byWord = line.words ? wordProgress(line.words, at, end) : null
          if (byWord !== null) {
            progress = byWord
          } else {
            const span = Math.max(1, end - start)
            progress = Math.max(0, Math.min(1, (at - start) / span))
          }
        }
      } else {
        lineIndexRef.current = -1
        currentText.current = ''
      }

      const { w, h, dpr } = sizeRef.current
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)

      // 状态在帧与帧之间变了：清完这一帧就收工，由启停 effect 决定何时再跑
      if (!shouldRunRef.current) {
        particles.current = []
        currentText.current = ''
        rafRef.current = 0
        return
      }

      const lay = cachedLayout(s, w, h)
      // 颜色漂移：主色、卡拉OK 色、发光色各算一次（内部有缓存，稳定后零分配）
      const mainColor = driftColor(s.color, nowSec, s.colorDrift)
      const karaokeColor = driftColor(s.karaokeColor, nowSec, s.colorDrift)
      const glowColor = driftColor(s.glowColor, nowSec, s.colorDrift)
      const lineH = s.fontSize * s.activeScale + s.lineGap
      const activeSize = s.fontSize * s.activeScale

      // 底衬：复杂壁纸/亮背景上单靠阴影不够
      if (s.plate > 0 && currentText.current) {
        const pad = activeSize * 0.5
        const boxW = Math.min(lay.maxWidth, measureW(ctx, s, currentText.current, activeSize) + pad * 2)
        const boxX = lay.align === 'center' ? lay.x - boxW / 2 : lay.align === 'right' ? lay.x - boxW : lay.x
        const alpha = (s.plate / 100) * 0.55
        ctx.save()
        ctx.globalAlpha = alpha
        ctx.fillStyle = s.plateColor
        roundRect(ctx, boxX, lay.lyricY - activeSize * 0.78, boxW, activeSize * 1.56, s.plateRadius)
        ctx.fill()
        ctx.restore()
      }

      /*
       * 上下文行：先画远的再画近的，保证当前行在最上层。
       * 透明度按距离阶梯衰减。
       */
      if (s.multiLine && linesNow && linesNow.length > 0 && lineIndexRef.current >= 0) {
        const idx = lineIndexRef.current
        for (let d = s.contextLines; d >= 1; d--) {
          for (const dir of CONTEXT_DIRS) {
            const i = idx + dir * d
            if (i < 0 || i >= linesNow.length) continue
            const text = linesNow[i].text
            if (!text) continue
            const fade = (1 - d / (s.contextLines + 1)) ** 1.4 * s.contextFade
            ctx.save()
            ctx.globalAlpha = Math.max(0.04, fade)
            applySpacing(ctx, s.letterSpacing)
            ctx.font = fontOf(s, s.fontSize * s.contextScale)
            ctx.textAlign = lay.align
            ctx.textBaseline = 'middle'
            ctx.fillStyle = mainColor
            if (s.shadow > 0) {
              ctx.shadowColor = 'rgba(0,0,0,0.9)'
              ctx.shadowBlur = s.shadow * 0.22
              ctx.shadowOffsetY = 1
            }
            ctx.fillText(text, lay.x, lay.lyricY + dir * d * lineH, lay.maxWidth)
            ctx.restore()
          }
        }
      }

      // 当前行：从下方轻推上来并淡入，同时做极轻微的呼吸缩放
      const text = currentText.current
      if (text) {
        const age = nowSec - textChangedAt.current
        const fadeSec = Math.max(0.001, s.fadeInMs / 1000)
        const t = Math.min(1, age / fadeSec)
        const eased = 1 - (1 - t) * (1 - t)
        // 呼吸：播放中缓慢起伏，幅度很小，静止画面才不会显得呆板
        // 呼吸不依赖播放状态：暂停时文字也该是「活着」的
        const breathe = 1 + s.breathe * Math.sin(nowSec * 1.6)

        ctx.save()
        ctx.globalAlpha = eased
        ctx.translate(lay.x, lay.lyricY + (1 - eased) * 12)
        ctx.scale(breathe, breathe)
        if (s.strokeWidth > 0) {
          applySpacing(ctx, s.letterSpacing)
          ctx.font = fontOf(s, activeSize)
          ctx.textAlign = lay.align
          ctx.textBaseline = 'middle'
          ctx.lineWidth = s.strokeWidth
          ctx.strokeStyle = s.strokeColor
          ctx.lineJoin = 'round'
          ctx.strokeText(text, 0, 0, lay.maxWidth)
        }
        applySpacing(ctx, s.letterSpacing)
        ctx.font = fontOf(s, activeSize)
        ctx.textAlign = lay.align
        ctx.textBaseline = 'middle'
        if (s.shadow > 0) {
          ctx.shadowColor = 'rgba(0,0,0,0.92)'
          ctx.shadowBlur = s.shadow * 0.3
          ctx.shadowOffsetY = 2
        }
        ctx.fillStyle = mainColor
        if (s.glow && s.glowBlur > 0) {
          ctx.shadowColor = glowColor
          ctx.shadowBlur = s.glowBlur
        }
        ctx.fillText(text, 0, 0, lay.maxWidth)

        /*
         * 卡拉OK：把已唱部分裁出来重画一遍高亮色。
         *
         * 用矩形裁剪而不是逐字 fillText：逐字要重新排字距，
         * 中英文混排时容易对不齐；裁剪只依赖整句边界，简单且准确。
         */
        if (s.karaoke && progress > 0.001 && progress < 0.999) {
          const full = measureW(ctx, s, text, activeSize)
          const startX = lay.align === 'center' ? -full / 2 : lay.align === 'right' ? -full : 0
          ctx.save()
          ctx.beginPath()
          ctx.rect(startX, -activeSize, full * progress, activeSize * 2)
          ctx.clip()
          ctx.fillStyle = karaokeColor
          if (s.glow && s.glowBlur > 0) {
            ctx.shadowColor = karaokeColor
            ctx.shadowBlur = s.glowBlur * 1.4
          }
          ctx.fillText(text, 0, 0, lay.maxWidth)
          ctx.restore()
        }
        ctx.restore()
      }

      // 歌曲名称：画在所有歌词之下，不参与淡入位移
      const meta = titleRef.current
      if (s.showTitle && meta.title) {
        const title = meta.artist ? `${meta.title} — ${meta.artist}` : meta.title
        ctx.save()
        applySpacing(ctx, s.letterSpacing)
        ctx.font = fontOf(s, s.titleFontSize)
        ctx.textAlign = lay.align
        ctx.textBaseline = 'middle'
        ctx.fillStyle = mainColor
        ctx.globalAlpha = 0.72
        if (s.shadow > 0) {
          ctx.shadowColor = 'rgba(0,0,0,0.9)'
          ctx.shadowBlur = s.shadow * 0.15
        }
        if (s.glow && s.glowBlur > 0) {
          ctx.shadowColor = glowColor
          ctx.shadowBlur = s.glowBlur * 0.6
        }
        ctx.fillText(title, lay.x, lay.titleY, lay.maxWidth)
        ctx.restore()
      }

      // 粒子：向上升腾 + 轻微重力 + 快速淡出
      const list = particles.current
      if (list.length > 0) {
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        for (let i = list.length - 1; i >= 0; i--) {
          const p = list[i]
          p.life -= dt
          if (p.life <= 0) {
            list.splice(i, 1)
            continue
          }
          p.vy += 26 * dt
          p.vx *= 1 - 0.9 * dt
          p.x += p.vx * dt
          p.y += p.vy * dt
          const tt = p.life / p.maxLife
          ctx.globalAlpha = tt * tt * 0.85
          ctx.fillStyle = '#cfeeff'
          ctx.beginPath()
          ctx.arc(p.x, p.y, p.size * tt, 0, 6.283185307179586)
          ctx.fill()
        }
        ctx.restore()
      }

      rafRef.current = requestAnimationFrame(draw)
    }
    drawRef.current = draw
    return () => {
      drawRef.current = null
      cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }
  }, [])

  /*
   * 按需启停帧循环。
   *
   * 歌词关掉或没有播放时，原来的循环仍然每帧清屏并新建一个粒子数组，
   * 白占一条 60fps 的合成链路。这里直接停掉，需要时再拉起来。
   */
  // biome-ignore lint/correctness/useExhaustiveDependencies: 这两个值是「何时启停」的触发条件，值本身走 ref
  useEffect(() => {
    if (shouldRunRef.current) {
      if (rafRef.current === 0 && drawRef.current) rafRef.current = requestAnimationFrame(drawRef.current)
      return
    }
    if (rafRef.current !== 0) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (canvas && ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
    particles.current = []
    currentText.current = ''
  }, [settings.enabled, payload.active])

  // 媒体停止时清空，避免残留上一首的歌词
  useEffect(() => {
    if (payload.active) return
    currentText.current = ''
    particles.current = []
  }, [payload.active])

  // 换歌时立刻清空：新歌前奏期间旧歌词会一直挂着，看起来像"没切换"
  // biome-ignore lint/correctness/useExhaustiveDependencies: 只在换歌时清零
  useEffect(() => {
    currentText.current = ''
    particles.current = []
    lineIndexRef.current = -1
  }, [payload.title])

  /*
   * canvas 必须始终挂载，不能提前 return null。
   *
   * 初始化（尺寸测量 + rAF 循环）的 effect 依赖是空数组，只在挂载时跑一次。
   * 若组件在 active=false 时返回 null，canvas 就不存在，effect 里
   * canvasRef.current 为 null 直接返回；等 active 变 true、canvas 真的挂上去时，
   * 那个 effect 已经不会再执行 —— 结果是画布尺寸恒为 0、循环从未启动，
   * 表现为「有歌词数据但画面一片空白」。
   *
   * 所以开关判断放进绘制循环，元素本身常驻。
   */
  return <canvas ref={canvasRef} className="lyrics-canvas" aria-live="polite" />
}

/**
 * 逐字时间轴下的进度 0..1。
 *
 * 每个字在它自己的时间段里线性推进，所以高亮是「一个字一个字亮过去」，
 * 和酷狗客户端看到的一致；没有逐字数据时返回 null，调用方退回整行均分。
 */
function wordProgress(
  words: Array<{ time: number; text: string }>,
  at: number,
  lineEnd: number
): number | null {
  if (words.length === 0) return null
  let total = 0
  for (const word of words) total += word.text.length
  if (total === 0) return null
  let sung = 0
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    if (at < word.time) break
    const next = i + 1 < words.length ? words[i + 1].time : lineEnd
    const span = Math.max(1, next - word.time)
    sung += word.text.length * Math.min(1, (at - word.time) / span)
  }
  return Math.min(1, sung / total)
}

/** 量一句文字的像素宽度 */
function measureW(ctx: CanvasRenderingContext2D, s: LyricsSettings, text: string, size: number): number {
  ctx.save()
  applySpacing(ctx, s.letterSpacing)
  ctx.font = fontOf(s, size)
  const w = ctx.measureText(text).width
  ctx.restore()
  return w
}

/** 圆角矩形路径；半径自动收敛到不超过短边一半 */
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

/**
 * 布局：歌词在上、歌名在下。
 *
 * position 表示歌词所在的纵向比例；开启歌名时整体上抬一点，
 * 否则靠近底部时歌名会被裁掉。
 */
function lyricLayout(
  settings: LyricsSettings,
  w: number,
  h: number
): { lyricY: number; titleY: number; align: CanvasTextAlign; x: number; maxWidth: number } {
  const align: CanvasTextAlign = settings.align
  const x = align === 'center' ? w / 2 : align === 'right' ? w * 0.92 : w * 0.08
  const maxWidth = w * 0.86
  const activeSize = settings.fontSize * settings.activeScale
  const lyricHalf = activeSize * 0.38
  const titleHalf = settings.titleFontSize * 0.5
  const gap = settings.titleGap
  const lineH = activeSize + settings.lineGap

  let lyricY = h * settings.position
  if (settings.showTitle) {
    const needed = lyricHalf + gap + titleHalf * 2 + 8
    lyricY = Math.min(lyricY, h - needed)
    lyricY = Math.max(lyricY, lyricHalf + 4)
  }
  // 多行模式要留出上下文空间，否则最上面一行会被切掉
  if (settings.multiLine) {
    const headroom = lineH * settings.contextLines + activeSize * 0.5
    lyricY = Math.max(lyricY, headroom)
    const tailroom = lineH * settings.contextLines + 8
    if (!settings.showTitle) lyricY = Math.min(lyricY, h - tailroom)
  }
  /*
   * 歌名要落在**所有上下文行之下**。
   * 只按 lyricHalf 算时，多行模式下歌名会直接压到最后一行上。
   */
  const belowLyric = settings.multiLine ? lineH * settings.contextLines : 0
  let titleY = lyricY + belowLyric + lyricHalf + gap + titleHalf
  // 歌名被顶出画面时把整块往上挪
  if (settings.showTitle) {
    const overflow = titleY + titleHalf + 6 - h
    if (overflow > 0) {
      lyricY -= overflow
      titleY -= overflow
    }
  }
  return { lyricY, titleY, align, x, maxWidth }
}
