import type { AudioSourceInfo } from '../../shared/status'
import type { CaptureProvider } from './CaptureProvider'
import { CaptureError } from './errors'

/**
 * 方案A：Electron 内置的系统音频 loopback。
 * getDisplayMedia 硬性要求带视频轨，拿到后立刻停掉，只保留音频轨。
 * 捕获的是系统默认输出设备的混音，无法指定具体设备。
 */
export class LoopbackDisplayMediaProvider implements CaptureProvider {
  readonly id = 'loopback' as const
  readonly selectable = false

  private stream: MediaStream | null = null
  private endedListener: (() => void) | null = null
  private closing = false

  onEnded(listener: () => void): void {
    this.endedListener = listener
  }

  async listSources(): Promise<AudioSourceInfo[]> {
    if (!navigator.mediaDevices?.enumerateDevices) return []
    const devices = await navigator.mediaDevices.enumerateDevices()
    return devices
      .filter(device => device.kind === 'audiooutput')
      .map((device, index) => ({
        id: device.deviceId,
        label: device.label || `输出设备 ${index + 1}`,
        isDefault: device.deviceId === 'default'
      }))
  }

  async open(ctx: AudioContext, _sourceId: string | null, signal: AbortSignal): Promise<AudioNode> {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new CaptureError('unsupported', '当前环境不支持 getDisplayMedia')
    }
    const stream = await this.requestStream()
    console.info(
      `[spectrum] getDisplayMedia 返回轨道：${
        stream
          .getTracks()
          .map(track => `${track.kind}:${track.readyState}:${track.label || '无标签'}`)
          .join(', ') || '（空）'
      }`
    )
    if (signal.aborted) {
      stopTracks(stream)
      throw new CaptureError('aborted', '启动已取消')
    }
    const audio = stream.getAudioTracks()[0]
    if (!audio) {
      stopTracks(stream)
      throw new CaptureError('no-audio-track', '没有拿到系统音频轨（主进程未返回 loopback）')
    }
    // 视频轨只是 API 的硬性要求，立刻停掉，避免无谓的屏幕采集开销
    for (const track of stream.getVideoTracks()) track.stop()

    this.closing = false
    this.stream = stream
    audio.addEventListener('ended', this.handleEnded)
    stream.addEventListener('inactive', this.handleEnded)
    console.info(
      `[spectrum] loopback 已连接：音轨 ${stream.getAudioTracks().length} 条，视频轨 ${stream.getVideoTracks().length} 条（已停止）`
    )
    return ctx.createMediaStreamSource(stream)
  }

  async close(): Promise<void> {
    this.closing = true
    const stream = this.stream
    this.stream = null
    if (!stream) return
    stream.removeEventListener('inactive', this.handleEnded)
    for (const track of stream.getTracks()) {
      track.removeEventListener('ended', this.handleEnded)
      track.stop()
    }
  }

  /**
   * 优先用带约束的请求形状（关闭语音处理链，避免音乐被处理得发闷）；
   * 个别平台拒绝该形状时退回最简形状，再对音轨单独关闭语音处理。
   */
  private async requestStream(): Promise<MediaStream> {
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    try {
      return await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: 320 }, height: { ideal: 180 }, frameRate: { ideal: 1 } },
        audio
      })
    } catch (err) {
      if (!(err instanceof Error) || (err.name !== 'OverconstrainedError' && err.name !== 'TypeError'))
        throw err
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      const track = stream.getAudioTracks()[0]
      if (track) void track.applyConstraints(audio).catch(() => undefined)
      return stream
    }
  }

  private readonly handleEnded = (): void => {
    if (this.closing) return
    console.info('[spectrum] loopback 音频流意外结束，准备重建')
    this.endedListener?.()
  }
}

function stopTracks(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop()
}
