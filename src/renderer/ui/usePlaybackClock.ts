import { useEffect, useRef, useState } from 'react'

/**
 * 播放时钟：把"低频的 SMTC 位置"补成"每帧平滑推进的时间"。
 *
 * 为什么需要这一层：
 *   Windows SMTC 的时间轴不是实时的 —— 浏览器/播放器往往几秒才更新一次 position，
 *   有的甚至只在暂停/拖动时才更新。直接拿它当播放进度，歌词会一直停在第一句。
 *
 * 做法：
 *   - 收到新的 SMTC 位置时作为锚点，记录当时的本地时间
 *   - 每帧用 (now - anchorWall) 推算当前位置
 *   - 若新位置与推算值偏差过大（换歌、拖动进度条），直接跳到新位置
 *   - 状态为暂停时停止推进
 */
const JUMP_THRESHOLD_MS = 1500
/** 落后超过这个量就认定为用户拖动进度条，而不是 SMTC 更新滞后 */
const SEEK_BACK_MS = 6000

export function usePlaybackClock(positionMs: number, status: string, title: string, active: boolean): number {
  const anchorPos = useRef(0)
  const anchorWall = useRef(0)
  const [clock, setClock] = useState(0)
  const lastTitle = useRef('')

  useEffect(() => {
    const now = performance.now()
    const playing = status === 'Playing'
    // 换歌时无条件以新位置为准，避免沿用上一首的时间轴
    const songChanged = title !== lastTitle.current
    if (songChanged) lastTitle.current = title

    const predicted = playing ? anchorPos.current + (now - anchorWall.current) : anchorPos.current
    const drift = Math.abs(positionMs - predicted)

    if (songChanged || !playing || !active) {
      // 换歌 / 暂停 / 停止：直接对齐到系统给的位置
      anchorPos.current = positionMs
      anchorWall.current = now
      setClock(positionMs)
      return
    }

    if (drift > JUMP_THRESHOLD_MS) {
      if (positionMs > predicted) {
        // 系统位置领先 → 用户快进，或系统追上来了，直接跟过去
        anchorPos.current = positionMs
        anchorWall.current = now
        setClock(positionMs)
        return
      }

      /*
       * 系统位置落后：绝大多数情况是 SMTC 推送延迟，属于常态，
       * 保持本地时钟继续推进即可。
       *
       * 只有两种情况才承认是用户真的往回拖：从头重播（位置接近 0），
       * 或者回退幅度大到不可能是延迟。原先用一个「连续落后 2 次」的
       * 计数器判断，但播放器推送慢时正常滞后也会被误判成 seek，
       * 于是每几秒跳一次 —— 表现就是歌词周期性闪。
       */
      const isRestart = positionMs < 1000
      const isBigSeekBack = predicted - positionMs > SEEK_BACK_MS
      if (isRestart || isBigSeekBack) {
        anchorPos.current = positionMs
        anchorWall.current = now
        setClock(positionMs)
      }
      return
    }

    /*
     * 小偏差：只允许**向前**校正。
     *
     * 之前这里无条件 `anchorPos = positionMs`，看似「只校正锚点」，
     * 但锚点变小之后，下一次 `anchorPos + (now - anchorWall)` 也就变小了 ——
     * 等于让时钟往回跳。
     *
     * 而 SMTC 的位置天然比本地外推落后（推送有延迟），于是每次收到推送
     * 时钟都回跳几十到几百毫秒。行号在两句边界附近反复切换，
     * 每切一次就触发一次消散动画，肉眼看到的就是「歌词一闪一闪」。
     *
     * 系统落后属于常态，保持本地推进即可；只有系统领先（用户快进、
     * 或推送追上来）才真正需要校正。
     */
    if (positionMs > predicted) {
      anchorPos.current = positionMs
      anchorWall.current = now
    }
  }, [positionMs, status, title, active])

  useEffect(() => {
    if (!active || status !== 'Playing') return
    let raf = 0
    let lastSec = -1
    const tick = (): void => {
      const t = anchorPos.current + (performance.now() - anchorWall.current)
      // 每帧 setState 会带来 60 次/秒的无谓重渲染；但只在跨秒时更新又太粗 ——
      // LRC 时间戳精确到 10ms，卡在整秒边界会让每句最多晚 1 秒才出现。
      // 折中：250ms 粒度（4 次/秒），视觉上已经跟得上，开销可以忽略。
      const slot = Math.floor(t / 250)
      if (slot !== lastSec) {
        lastSec = slot
        setClock(t)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [active, status])

  return clock
}
