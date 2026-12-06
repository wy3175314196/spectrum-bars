/** 顶部热区高度上限（DIP）：指针进入这一条就认为用户想唤出浮动控件 */
export const TITLE_HOT_STRIP = 48

/** 控件自动淡出前的等待时间 */
export const TITLE_HIDE_DELAY_MS = 2500

/**
 * 判断指针是否落在顶部热区。
 *
 * 频谱窗口现在整体不接收鼠标，这个判定已不再用于交互，
 * 保留它是为了让"窗口很矮时热区按比例收缩"这类几何约束仍有测试覆盖，
 * 也方便将来若需要重新引入悬浮控件时直接复用。
 *
 * @param clientY 指针相对窗口顶部的 y
 * @param viewportHeight 窗口高度
 */
export function inTitleHotStrip(clientY: number, viewportHeight: number): boolean {
  if (!Number.isFinite(clientY) || !Number.isFinite(viewportHeight)) return false
  if (viewportHeight <= 0) return false
  if (clientY < 0) return false
  // 窗口很矮时热区不能吃掉整块画面，最多占四分之一
  const limit = Math.min(TITLE_HOT_STRIP, viewportHeight / 4)
  return clientY <= limit
}
