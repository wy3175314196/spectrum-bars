import type { AudioSourceInfo } from '../../shared/status'
import type { CaptureProvider } from './CaptureProvider'
import { reportPcmBacklog } from './captureMetrics'
import { CaptureError } from './errors'
import pcmWorkletUrl from './pcmWorklet.ts?worker&url'

/**
 * 方案B：原生 WASAPI loopback。
 * 主进程拉起侧车进程采集指定输出设备，PCM 经 IPC 送到这里，
 * 再由 AudioWorklet 送进与方案A 完全相同的 AnalyserNode 链路。
 */
export class NativeWasapiProvider implements CaptureProvider {
  readonly id = 'native' as const
  readonly selectable = true

  private node: AudioWorkletNode | null = null
  private offPcm: (() => void) | null = null
  private offStopped: (() => void) | null = null
  private endedListener: (() => void) | null = null
  private closing = false

  onEnded(listener: () => void): void {
    this.endedListener = listener
  }

  listSources(): Promise<AudioSourceInfo[]> {
    return window.spectrum.capture.listNative()
  }

  async open(ctx: AudioContext, sourceId: string | null, signal: AbortSignal): Promise<AudioNode> {
    const info = await window.spectrum.capture.startNative(sourceId)
    if (signal.aborted) {
      await window.spectrum.capture.stopNative()
      throw new CaptureError('aborted', '启动已取消')
    }
    await ctx.audioWorklet.addModule(pcmWorkletUrl)
    const node = new AudioWorkletNode(ctx, 'pcm-source', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { sampleRate: info.sampleRate }
    })

    this.closing = false
    this.node = node
    // worklet 每约 0.7 秒回报一次积压量，转到共享指标供 Engine 观测
    node.port.onmessage = (event: MessageEvent<{ backlog?: number }>) => {
      const backlog = Number(event.data?.backlog)
      if (Number.isFinite(backlog)) reportPcmBacklog(backlog)
    }
    this.offPcm = window.spectrum.capture.onPcm(frames => {
      // 上下文被挂起时 worklet 不会消费消息，端口队列只涨不落；
      // 积压的 PCM 也没有"补播"的价值（可视化只要当下），直接丢弃
      if (ctx.state !== 'running') return
      node.port.postMessage(frames, [frames])
    })
    this.offStopped = window.spectrum.capture.onNativeStopped(reason => {
      if (this.closing) return
      console.warn(`[spectrum] 原生采集已停止：${reason}`)
      this.endedListener?.()
    })
    console.info(
      `[spectrum] 原生 loopback 已连接：${info.deviceName}，混音格式 ${info.channels} 声道，采样率 ${info.sampleRate}`
    )
    return node
  }

  async close(): Promise<void> {
    this.closing = true
    this.offPcm?.()
    this.offPcm = null
    this.offStopped?.()
    this.offStopped = null
    this.node?.disconnect()
    this.node = null
    await window.spectrum.capture.stopNative()
  }
}
