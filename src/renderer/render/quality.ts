/**
 * 画质档位与渲染预算。
 *
 * 放在 render 层而不是 engine 层：渲染器要按预算决定画什么，
 * 而分层约束不允许 render 反向依赖 engine。
 * 掉帧检测（engine 层）读这里定义的类型，方向是允许的。
 */
import type { QualityLevel } from '../../shared/quality'

export type { QualityLevel }

export interface QualityBudget {
  /** 粒子发射率与存活上限的倍率 0..1 */
  particleScale: number
  /** 逐柱辉光（每柱一个径向渐变，最贵的一项） */
  allowBloom: boolean
  /** 柱内能量流光（每柱一次裁剪 + 渐变） */
  allowEnergyFlow: boolean
  /** 景深压暗（一次全画布渐变填充） */
  allowDepth: boolean
  /** 柱顶高光、峰值保持、端点冲击波等装饰项 */
  allowDecorative: boolean
}

const BUDGETS: Record<QualityLevel, QualityBudget> = {
  0: { particleScale: 1, allowBloom: true, allowEnergyFlow: true, allowDepth: true, allowDecorative: true },
  1: {
    particleScale: 0.55,
    allowBloom: true,
    allowEnergyFlow: false,
    allowDepth: true,
    allowDecorative: true
  },
  2: {
    particleScale: 0.2,
    allowBloom: false,
    allowEnergyFlow: false,
    allowDepth: false,
    allowDecorative: false
  }
}

export function budgetFor(level: QualityLevel): QualityBudget {
  return BUDGETS[level]
}
