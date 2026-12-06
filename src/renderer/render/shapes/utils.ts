/**
 * 形态绘制共用的小工具。
 *
 * 抽出来的理由：这些函数被多个形态使用，且都是纯函数、零副作用，
 * 放在 1500 行的渲染器里既找不到也不好测。
 */

export const TAU = Math.PI * 2

/** 把半高按行数切成等高的阶梯，方格/串珠形态用 */
export function stepHeightFor(half: number, rows: number): number {
  return (half * 2) / rows
}

/** 取小数部分，用于确定性哈希 */
export function fract(v: number): number {
  return v - Math.floor(v)
}
