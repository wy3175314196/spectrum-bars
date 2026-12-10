import { useEffect, useRef } from 'react'
import type { AppearanceSettings } from '../../shared/settings'
import { PreviewRenderer } from '../preview/PreviewRenderer'

/** 预览画布高度；用 CSS 变量 --preview-height 可以覆盖 */
const PREVIEW_HEIGHT_CSS = 'var(--preview-height, 140px)'

interface PreviewStageProps {
  /** 当前外观设置；变化时立刻重画 */
  appearance: AppearanceSettings
}

/**
 * 设置面板顶部的实时预览。
 *
 * 用当前的外观设置 + 一段合成频谱画出真实效果，
 * 拖滑块时不用切回桌面去确认。
 *
 * DOM 结构：
 *   div.preview
 *     span.preview__label
 *     canvas.preview__canvas
 *
 * 渲染器本身在 preview 层：分层检查不允许 ui 直接引用 render，
 * 所以这里只负责画布与生命周期。
 */
export function PreviewStage({ appearance }: PreviewStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const rendererRef = useRef<PreviewRenderer | null>(null)
  const appearanceRef = useRef(appearance)
  appearanceRef.current = appearance
  /** 最近一次「有人在动」的时刻：设置变了，或指针/键盘有活动 */
  const activeAtRef = useRef(performance.now())

  /*
   * 渲染器、尺寸与帧循环。
   *
   * 依赖故意留空：会变的东西都走 ref。
   * 把 appearance 放进依赖会让每次拖滑块都重启 rAF，画面会明显卡一下。
   */
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    let renderer: PreviewRenderer
    try {
      renderer = new PreviewRenderer(canvas)
    } catch (err) {
      console.warn('[spectrum] 预览画布初始化失败', err)
      return
    }
    rendererRef.current = renderer

    let width = 0
    let height = 0
    let dpr = 0

    /** 画布尺寸跟随面板内容区宽度；高度固定，只看宽度与 DPR 变化 */
    const measure = (): void => {
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      const ratio = window.devicePixelRatio || 1
      if (w <= 0 || h <= 0) return
      if (w === width && h === height && ratio === dpr) return
      width = w
      height = h
      dpr = ratio
      renderer.resize(w, h, ratio)
    }

    // 面板宽度变化（窗口缩放、窗口最大化）都会触发
    const observer = new ResizeObserver(() => measure())
    observer.observe(canvas)
    measure()
    // 先定尺寸再套外观：布局依赖两者，顺序反了会少算一次柱数
    renderer.applyAppearance(appearanceRef.current)

    let raf = 0
    let last = 0

    /*
     * 预览按需渲染。
     *
     * 面板开着的时候主窗口也在跑满 60fps，两个渲染器抢同一份 GPU/CPU。
     * 之前固定 30fps 仍然偏重：实测只要预览在跑，主窗口就掉到 56fps、p95 翻倍；
     * 设置窗口最大化后预览画布和主窗口差不多大，更糟。
     *
     * 现在分两档：有人动（拖滑块、指针或键盘活动）时 15fps，
     * 安静下来降到 4fps —— 预览只是"看得出效果"，静止时不需要跟音乐同步。
     */
    const ACTIVE_FRAME_MS = 1000 / 15
    const IDLE_FRAME_MS = 1000 / 4
    const ACTIVE_WINDOW_MS = 2500

    const markActive = (): void => {
      activeAtRef.current = performance.now()
    }
    // 指针与键盘活动都算"有人在看"，拖滑块时不必再单独处理
    document.addEventListener('pointermove', markActive, { passive: true })
    document.addEventListener('pointerdown', markActive, { passive: true })
    document.addEventListener('keydown', markActive)

    const tick = (now: number): void => {
      raf = requestAnimationFrame(tick)
      const active = now - activeAtRef.current < ACTIVE_WINDOW_MS
      const minFrame = active ? ACTIVE_FRAME_MS : IDLE_FRAME_MS
      const elapsed = last === 0 ? minFrame : now - last
      // 还没到该画的时刻就跳过这一帧
      if (elapsed < minFrame - 1) return
      last = now
      renderer.render(Math.min(0.05, elapsed / 1000))
    }

    const start = (): void => {
      if (raf !== 0) return
      last = 0
      raf = requestAnimationFrame(tick)
    }

    const stop = (): void => {
      if (raf === 0) return
      cancelAnimationFrame(raf)
      raf = 0
    }

    // 面板被隐藏（最小化、被遮挡）时停掉循环，可见时再接上
    const onVisibility = (): void => {
      if (document.hidden) stop()
      else start()
    }

    document.addEventListener('visibilitychange', onVisibility)
    if (!document.hidden) start()

    return () => {
      stop()
      observer.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      document.removeEventListener('pointermove', markActive)
      document.removeEventListener('pointerdown', markActive)
      document.removeEventListener('keydown', markActive)
      rendererRef.current = null
      // 离屏画布与粒子缓冲不能只等 GC：面板重挂载会再造一份
      renderer.dispose()
    }
  }, [])

  /*
   * 外观变化：立刻套用，下一帧就能看到新效果。
   *
   * 不做引用比较：mergeSettings 每次都产出新的 appearance 对象，
   * 改音频、改歌词也会走到这里。真正的开销（重排、渐变重建）在渲染器里按内容做了 diff，
   * 这里无脑转发即可。
   */
  useEffect(() => {
    // 设置变了就是"有人在动"：把预览拉回 30fps
    activeAtRef.current = performance.now()
    rendererRef.current?.applyAppearance(appearance)
  }, [appearance])

  return (
    <div className="preview">
      <span className="preview__label">实时预览</span>
      <canvas
        ref={canvasRef}
        className="preview__canvas"
        style={{ display: 'block', width: '100%', height: PREVIEW_HEIGHT_CSS }}
        role="img"
        aria-label="频谱实时预览"
      />
    </div>
  )
}
