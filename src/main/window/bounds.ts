import type { WindowBounds } from '../../shared/settings'

interface Size {
  width: number
  height: number
}

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * 只取判定需要的字段，便于单测直接构造。
 *
 * 用 bounds（整块屏幕）而不是 workArea（扣掉任务栏）：
 * 任务栏一旦自动隐藏，workArea 会恢复成整屏，而窗口还停在旧尺寸，
 * 屏幕底部就会露出一条缝。铺满整屏才能在任何任务栏状态下都严丝合缝。
 */
export interface DisplayArea {
  bounds: Rect
  /** 保留字段以便兼容旧调用；计算不再使用 */
  workArea?: Rect
}

/** 不再留边距：用户要求"铺满屏幕" */
const EDGE_MARGIN = 0

/**
 * 选出频谱窗口该铺的那块屏。
 *
 * displayId 为 null、或者那块屏已经拔掉时都回退主屏 ——
 * 设置里存的是 Electron 的 display id，拔插后 id 会变，不能当成永久标识。
 */
export function pickDisplay<T extends { id: number }>(
  displays: T[],
  displayId: number | null,
  primary: T
): T {
  if (displayId === null) return primary
  return displays.find(display => display.id === displayId) ?? primary
}

/**
 * 计算启动时的窗口矩形：始终在主屏工作区居中，尺寸按屏幕自适应。
 *
 * 为什么不沿用上次的位置：用户要求"每次启动都在屏幕中心"。
 * 桌面部件一旦被拖到角落，下次启动就找不到了，居中是最稳的默认。
 *
 * 尺寸按比例算而不是写死像素：4K 屏上 1180px 太窄，1366 屏上又嫌大，
 * 比例能跟着屏幕走。结果会夹在 [最小尺寸, 工作区减去边距] 之间。
 *
 * 坐标是 DIP（Electron 的 getBounds 本身就是 DIP），不做物理像素换算。
 */
export function adaptiveBounds(
  displays: DisplayArea[],
  minSize: Size,
  /** 占工作区的比例 0..1，默认铺满 */
  ratio = 1
): WindowBounds {
  const primary = displays[0]?.bounds ?? { x: 0, y: 0, width: 1920, height: 1080 }

  const maxWidth = Math.max(minSize.width, primary.width - EDGE_MARGIN * 2)
  const maxHeight = Math.max(minSize.height, primary.height - EDGE_MARGIN * 2)

  const k = Math.max(0.1, Math.min(1, ratio))
  const width = Math.round(Math.min(maxWidth, Math.max(minSize.width, primary.width * k)))
  const height = Math.round(Math.min(maxHeight, Math.max(minSize.height, primary.height * k)))

  return {
    x: Math.round(primary.x + (primary.width - width) / 2),
    y: Math.round(primary.y + (primary.height - height) / 2),
    width,
    height
  }
}
