/**
 * 帧统计与自动降级。
 *
 * 目的：桌面部件是长期挂着的，帧率必须能被观测、能在掉帧时自救。
 * 三步：
 *   1. 记录每帧耗时，算滚动 FPS 与 p95（p95 比平均值更能反映"时不时卡一下"）
 *   2. 连续若干个采样窗口低于阈值 → 降一档画质
 *   3. 连续若干个窗口显著高于阈值 → 升一档（带迟滞，避免来回抖）
 *
 * 画质档位只影响"画多少"，不影响"画什么"：形态和配色不变，只减粒子与昂贵特效。
 */

import type { QualityLevel } from '../../shared/quality'

/** 采样窗口时长：每 500ms 结算一次，够快又不至于被单帧抖动带偏 */
const WINDOW_MS = 500
/** 掉帧判定：窗口平均帧率低于该值就记一次"差" */
const LOW_FPS = 42
/** 降级阈值：连续这么多个差窗口才降，避免瞬时卡顿就砍画质 */
const DOWN_STREAK = 4
/** 升级阈值：连续这么多个好窗口才升，要求比降级更严 */
const UP_STREAK = 10
/** 好窗口的帧率下限：低于它不升档 */
const GOOD_FPS = 56

export class FrameStats {
  private windowStart = 0
  private windowFrames = 0
  /** 本窗口累计的帧间隔，用于算 p95 */
  private samples: number[] = []
  private lowStreak = 0
  private goodStreak = 0

  private fps = 0
  private p95 = 0
  private level: QualityLevel = 0
  /** 是否因为掉帧而降过级，UI 用来提示用户 */
  private degraded = false

  /** 每帧调用；返回是否发生了档位变化 */
  step(now: number, dtMs: number, autoDegrade: boolean): boolean {
    if (this.windowStart === 0) {
      this.windowStart = now
      return false
    }
    this.windowFrames++
    // 只统计合理范围，避免切换显示器后的大跳变污染 p95
    if (dtMs > 0 && dtMs < 200) this.samples.push(dtMs)
    if (now - this.windowStart < WINDOW_MS) return false

    const elapsed = now - this.windowStart
    const measured = (this.windowFrames * 1000) / elapsed
    this.fps = measured
    if (this.samples.length > 0) {
      const sorted = this.samples.slice().sort((a, b) => a - b)
      this.p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]
    }
    this.windowStart = now
    this.windowFrames = 0
    this.samples.length = 0

    if (!autoDegrade) {
      // 关掉自动降级时只观测不干预，并把档位锁回最高
      this.lowStreak = 0
      this.goodStreak = 0
      if (this.level !== 0) {
        this.level = 0
        this.degraded = false
        return true
      }
      return false
    }

    if (measured < LOW_FPS) {
      this.lowStreak++
      this.goodStreak = 0
    } else if (measured >= GOOD_FPS) {
      this.goodStreak++
      this.lowStreak = 0
    } else {
      // 中间地带：两个计数都停，避免临界抖动
      this.goodStreak = 0
    }

    if (this.lowStreak >= DOWN_STREAK && this.level < 2) {
      this.level = (this.level + 1) as QualityLevel
      this.lowStreak = 0
      this.degraded = true
      return true
    }
    if (this.goodStreak >= UP_STREAK && this.level > 0) {
      this.level = (this.level - 1) as QualityLevel
      this.goodStreak = 0
      if (this.level === 0) this.degraded = false
      return true
    }
    return false
  }

  get currentFps(): number {
    return Math.round(this.fps)
  }

  /** 95 分位帧耗时（毫秒），越大说明卡顿越明显 */
  get frameTimeP95(): number {
    return Math.round(this.p95 * 10) / 10
  }

  get quality(): QualityLevel {
    return this.level
  }

  get isDegraded(): boolean {
    return this.degraded
  }

  reset(): void {
    this.windowStart = 0
    this.windowFrames = 0
    this.samples.length = 0
    this.lowStreak = 0
    this.goodStreak = 0
    this.fps = 0
    this.p95 = 0
    this.level = 0
    this.degraded = false
  }
}
