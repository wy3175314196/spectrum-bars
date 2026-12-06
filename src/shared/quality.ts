/**
 * 画质档位。
 *
 * 放 shared 是因为三处都要用：渲染器（决定画什么）、
 * 掉帧检测（决定切哪一档）、设置界面（显示当前档位名）。
 * 三者分属 render / engine / ui 三层，只有 shared 能被同时引用。
 */
export type QualityLevel = 0 | 1 | 2

export const QUALITY_LABELS: Record<QualityLevel, string> = {
  0: '完整',
  1: '均衡',
  2: '精简'
}
