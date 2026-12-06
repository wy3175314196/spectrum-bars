/** 可选的音频输入源 */
export interface AudioSourceInfo {
  id: string
  label: string
  isDefault: boolean
}

export type CaptureState = 'idle' | 'starting' | 'running' | 'recovering' | 'needs-gesture' | 'error'

/** 采集状态机的对外快照（渲染进程 UI 只读这个） */
export interface CaptureStatus {
  state: CaptureState
  /** 需要用户处理的问题（权限、手势、失败原因） */
  message: string | null
  /** 临时提示（设备变化、长时间静音） */
  notice: string | null
  sources: AudioSourceInfo[]
  selectable: boolean
  providerId: 'loopback' | 'native' | 'mock'
}

export interface EngineStatus extends CaptureStatus {
  barCount: number
  /** 实测帧率（每秒结算一次） */
  fps: number
  /** 95 分位帧耗时，毫秒 */
  frameTimeP95: number
  /** 当前画质档位：0 完整 / 1 均衡 / 2 精简 */
  quality: number
  /** 是否因为掉帧而降过画质，用于在界面上提示 */
  degraded: boolean
  /** PCM 环形缓冲积压样本数，持续偏高说明主线程跟不上 */
  pcmBacklog: number
  /**
   * 当前音频能量 0..1（最近若干帧的峰值包络）。
   *
   * 用途：当 SMTC 拿不到播放状态时，用它判断「系统确实在出声」，
   * 从而在没有任何媒体会话信息的情况下也能让歌词跑起来。
   */
  energy?: number
}
