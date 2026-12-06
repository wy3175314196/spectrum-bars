/**
 * 边缘渐隐权重。
 * @param u 柱中心在画布中的归一化位置（0..1）
 * @param edgeRange 渐隐带宽度，占画布宽度的比例
 */
export function edgeWeight(u: number, edgeRange: number): number {
  if (edgeRange <= 0) return 1
  const distance = Math.min(u, 1 - u)
  if (distance >= edgeRange) return 1
  if (distance <= 0) return 0
  const t = distance / edgeRange
  return t * t * (3 - 2 * t)
}
