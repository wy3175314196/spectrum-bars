/**
 * 采集层的运行时指标。
 *
 * 为什么用模块级单例：PCM 积压产生在 AudioWorklet（音频线程），
 * 观测方是 Engine（渲染层）。两者之间隔着采集层对外的 CaptureProvider 契约，
 * 而这个契约只关心"把音频接进 AudioContext"，不该为了一个数字扩接口。
 * 用一个小模块持有最新值，写入方和读取方都只依赖它，层间依赖不变。
 */
export interface CaptureMetrics {
  /** PCM 环形缓冲当前积压样本数 */
  pcmBacklog: number
}

export const captureMetrics: CaptureMetrics = { pcmBacklog: 0 }

/** 由采集层写入（worklet 回报时） */
export function reportPcmBacklog(backlog: number): void {
  captureMetrics.pcmBacklog = backlog
}

/** 由 Engine 读取 */
export function readPcmBacklog(): number {
  return captureMetrics.pcmBacklog
}
