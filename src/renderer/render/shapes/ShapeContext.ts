import type { BarStyle, GradientColors, SpectrumShape } from '../../../shared/settings'

/**
 * 形态绘制上下文。
 *
 * 抽取理由（Fowler「Introduce Parameter Object」）：
 * drawShape 原本有 19 个位置参数，调用方与实现方都很难读，
 * 多加一个参数就要同步改所有分支。收成一个对象后：
 *   - 每个形态绘制器只声明自己用到的字段
 *   - 新增字段不会影响已有调用
 *   - 参数语义靠字段名自解释，不必看调用顺序
 */
export interface ShapeContext {
  ctx: CanvasRenderingContext2D
  /** 每根柱的半高（像素） */
  halfs: Float32Array
  /** 有效柱数 */
  n: number
  /** 每根柱的左边 x 坐标 */
  x: Float32Array
  /** 边缘淡出系数 0..1 */
  edgeAlpha: Float32Array
  /** 每根柱的原始能量 0..1 */
  levels: Float32Array
  barWidth: number
  radius: number
  centerY: number
  colors: GradientColors | undefined
  /** 渐变两端色，供曲线/光束使用 */
  ends: { first: string; last: string }
  /** 无法逐柱取色时的兜底渐变 */
  fallback: CanvasGradient
  useSpectrumColor: boolean
  verticalGradient: boolean
  intensity: number
  /** 是否上下对称；false 时只画上半部分 */
  mirrored: boolean
  barStyle: BarStyle
  hollow: boolean
  outline: boolean
  /** 按柱索引取颜色（跟随频率或兜底） */
  colorAt: (i: number) => string | CanvasGradient
  /** 采样点间距，用于峰值块等需要跨柱计算的地方 */
  pitch: number
  /** 画布 CSS 宽高：极坐标形态要按画布尺寸铺开 */
  cssWidth: number
  cssHeight: number
  /** 柱体轮廓路径：立体柱等形态要复用同一套轮廓逻辑 */
  barPath: BarPathFn
}

/** 柱体轮廓：按轮廓变体生成路径，不负责填充 */
export type BarPathFn = (
  ctx: CanvasRenderingContext2D,
  bx: number,
  topY: number,
  w: number,
  h: number,
  r: number,
  style: BarStyle
) => void

/** 形态绘制器签名：拿到上下文就画，不持有状态 */
export type ShapePainter = (c: ShapeContext) => void

export type ShapePainters = Partial<Record<SpectrumShape, ShapePainter>>
