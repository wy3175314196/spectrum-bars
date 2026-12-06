const TOLERANCE_MS = 1

/**
 * 帧率上限的纯函数：决定这一帧画不画，以及画完后"上一次绘制时刻"推进到哪里。
 *
 * 留 1ms 容差，避免 60Hz 屏上因时间戳抖动被误判为超速而丢帧；
 * 余数落在容差内时按"已满一个间隔"处理，否则相位不前进，会连续多画帧。
 * @returns 本次应绘制的时间戳；null 表示跳过这一帧
 */
export function nextFrameTime(now: number, last: number, minInterval: number): number | null {
  if (minInterval <= 0) return now
  const elapsed = now - last
  if (elapsed < minInterval - TOLERANCE_MS) return null
  const remainder = elapsed % minInterval
  return remainder >= minInterval - TOLERANCE_MS ? now : now - remainder
}
