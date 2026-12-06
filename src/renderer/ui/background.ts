/**
 * 背景固定为「完全透明」。
 *
 * 项目定位是贴在桌面上的频谱部件，任何底色都会盖住壁纸，
 * 所以这里不再提供 solid / glass 分支 —— 覆盖层永远不绘制背景。
 *
 * 保留这个函数是为了让调用方仍然拿到三个 CSS 变量，
 * 避免为了一个常量去改多处设置逻辑。
 */
export interface BackgroundStyle {
  /** 覆盖层的 background 值，恒为 transparent */
  bg: string
  /** backdrop-filter 的模糊半径，恒为 0 */
  blur: string
  /** backdrop-filter 的饱和度，恒为 100% */
  saturate: string
}

export function backgroundStyle(): BackgroundStyle {
  return { bg: 'transparent', blur: '0px', saturate: '100%' }
}
