import type { AudioSourceInfo } from '../../shared/status'

/**
 * 采集层对外的唯一契约：只负责"把音频源接到 AudioContext 上"。
 * 不认识频谱、柱子、画布。
 */
export interface CaptureProvider {
  readonly id: 'loopback' | 'native' | 'mock'
  /** 是否允许用户指定具体设备（内置 loopback 只能跟随系统默认输出） */
  readonly selectable: boolean

  listSources(): Promise<AudioSourceInfo[]>

  /** 打开音频源并返回可连接的节点；signal 中止时必须自行清理并抛错 */
  open(ctx: AudioContext, sourceId: string | null, signal: AbortSignal): Promise<AudioNode>

  close(): Promise<void>

  /** 音频流意外结束（设备拔出、轨道 ended）时回调 */
  onEnded(listener: () => void): void
}
