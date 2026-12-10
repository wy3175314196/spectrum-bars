import type { ExportExt } from '../../shared/export'

/** 录制上限：到点自动停，避免分片无上限堆积在内存里 */
const MAX_RECORD_MS = 60_000
const RECORD_FPS = 30
const RECORD_BITS_PER_SECOND = 8_000_000
/** 优先 VP9，其次 VP8；浏览器不支持时整条链路直接放弃 */
const MIME_CANDIDATES = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']

export type SaveExport = (data: ArrayBuffer, ext: ExportExt) => Promise<string | null>

/**
 * 画布导出：截图（PNG，保留透明）与录屏（WebM）。
 *
 * 频谱与歌词是两块独立画布，导出时按顺序合成到一块离屏画布上，
 * 所以截图和录屏里都有歌词 —— 只导频谱的话用户会以为歌词丢了。
 */
export class CanvasExporter {
  private recorder: MediaRecorder | null = null
  private stream: MediaStream | null = null
  private chunks: Blob[] = []
  private raf = 0
  private autoStop: ReturnType<typeof setTimeout> | null = null
  private recording = false

  constructor(
    /** 参与合成的画布，第一块决定导出尺寸（频谱画布） */
    private readonly layers: () => HTMLCanvasElement[],
    private readonly save: SaveExport,
    private readonly onRecordingChange: (recording: boolean) => void
  ) {}

  get isRecording(): boolean {
    return this.recording
  }

  /** 截一张当前画面并存成 PNG；返回保存路径 */
  async snapshot(): Promise<string | null> {
    const blob = await this.compose('image/png')
    if (!blob) return null
    return this.save(await blob.arrayBuffer(), 'png')
  }

  /** 开始录制；浏览器不支持或没有可导出的画布时返回 false */
  startRecording(): boolean {
    if (this.recording) return false
    if (typeof MediaRecorder === 'undefined') return false
    const mime = MIME_CANDIDATES.find(candidate => MediaRecorder.isTypeSupported(candidate))
    if (!mime) return false

    const base = this.layers().find(canvas => canvas.width > 0 && canvas.height > 0)
    if (!base) return false
    const stage = document.createElement('canvas')
    stage.width = base.width
    stage.height = base.height
    const ctx = stage.getContext('2d')
    if (!ctx) return false

    // 录制期间逐帧合成：离屏画布必须一直有内容，captureStream 才会持续出帧
    const paint = (): void => {
      ctx.clearRect(0, 0, stage.width, stage.height)
      for (const layer of this.layers()) {
        if (layer.width > 0 && layer.height > 0) ctx.drawImage(layer, 0, 0, stage.width, stage.height)
      }
      this.raf = requestAnimationFrame(paint)
    }
    paint()

    const stream = stage.captureStream(RECORD_FPS)
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: RECORD_BITS_PER_SECOND })
    this.chunks = []
    recorder.ondataavailable = event => {
      if (event.data.size > 0) this.chunks.push(event.data)
    }
    // 每秒一个分片：内存里最多攒 MAX_RECORD_MS / 1000 个
    recorder.start(1000)

    this.stream = stream
    this.recorder = recorder
    this.recording = true
    this.onRecordingChange(true)
    this.autoStop = setTimeout(() => void this.stopRecording(), MAX_RECORD_MS)
    return true
  }

  /** 停止录制并存成 WebM；返回保存路径 */
  async stopRecording(): Promise<string | null> {
    const recorder = this.recorder
    if (!recorder) return null
    const mime = recorder.mimeType
    const blob = await new Promise<Blob | null>(resolve => {
      recorder.onstop = () => {
        resolve(this.chunks.length > 0 ? new Blob(this.chunks, { type: mime }) : null)
      }
      recorder.stop()
    })
    this.teardown()
    if (!blob) return null
    return this.save(await blob.arrayBuffer(), 'webm')
  }

  dispose(): void {
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop()
    this.teardown()
  }

  private compose(type: string): Promise<Blob | null> {
    const list = this.layers().filter(canvas => canvas.width > 0 && canvas.height > 0)
    const base = list[0]
    if (!base) return Promise.resolve(null)
    const out = document.createElement('canvas')
    out.width = base.width
    out.height = base.height
    const ctx = out.getContext('2d')
    if (!ctx) return Promise.resolve(null)
    for (const layer of list) ctx.drawImage(layer, 0, 0, out.width, out.height)
    return new Promise(resolve => out.toBlob(blob => resolve(blob), type))
  }

  private teardown(): void {
    if (this.autoStop !== null) {
      clearTimeout(this.autoStop)
      this.autoStop = null
    }
    if (this.raf !== 0) {
      cancelAnimationFrame(this.raf)
      this.raf = 0
    }
    for (const track of this.stream?.getTracks() ?? []) track.stop()
    this.stream = null
    this.recorder = null
    this.chunks = []
    if (this.recording) {
      this.recording = false
      this.onRecordingChange(false)
    }
  }
}
