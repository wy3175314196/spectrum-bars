import type { AudioSourceInfo, CaptureState, CaptureStatus } from '../../shared/status'
import type { AudioGraph } from './AudioGraph'
import type { CaptureProvider } from './CaptureProvider'
import { classifyError } from './errors'

const MAX_RETRIES = 5
const BACKOFF_MS = [500, 1000, 2000, 4000, 8000]

/**
 * 采集状态机：负责启动、热插拔重建、失败分类与退避重试。
 * 并发安全靠"代次号 + AbortController"：新的 start/restart 会让在途操作失效。
 */
export class CaptureSupervisor {
  private state: CaptureState = 'idle'
  private message: string | null = null
  private notice: string | null = null
  private noticeTimer: ReturnType<typeof setTimeout> | null = null
  private sources: AudioSourceInfo[] = []
  private sourcesLoaded = false
  private sourceId: string | null = null
  private generation = 0
  private abort: AbortController | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private retries = 0
  private disposed = false
  /**
   * open/close 全部串行执行。
   *
   * provider 是单实例：两个 start/restart 交错时，后到的 close() 会把前一个刚开好的
   * 会话拆掉（表现为"采集莫名断开"）。排队之后同一时刻只有一个操作在动，
   * 任何"关掉自己刚开的会话"都只会关到自己那一份。
   */
  private chain: Promise<void> = Promise.resolve()
  /** 当前是否有已打开的会话；用来避免叠着开，也避免关掉别人的会话 */
  private sessionOpen = false

  constructor(
    private readonly graph: AudioGraph,
    private readonly provider: CaptureProvider,
    private readonly emit: () => void
  ) {
    provider.onEnded(() => {
      if (this.state === 'running') void this.restart('音频流已结束')
    })
    graph.onStateChange(running => {
      if (!running && this.state === 'running') void this.recoverContext()
    })
  }

  status(): CaptureStatus {
    return {
      state: this.state,
      message: this.message,
      notice: this.notice,
      sources: this.sources,
      selectable: this.provider.selectable,
      providerId: this.provider.id
    }
  }

  async refreshSources(): Promise<void> {
    const sources = await this.provider.listSources().catch(() => [] as AudioSourceInfo[])
    if (this.disposed) return
    this.sources = sources
    this.sourcesLoaded = true
    this.emit()
  }

  start(): Promise<void> {
    return this.enqueue(() => this.doStart())
  }

  restart(_reason: string): Promise<void> {
    return this.enqueue(() => this.doRestart())
  }

  /** 关掉当前会话；返回的 Promise 在关闭完成后兑现，调用方据此决定后续动作 */
  dispose(): Promise<void> {
    this.disposed = true
    this.cancelPending()
    if (this.noticeTimer !== null) {
      clearTimeout(this.noticeTimer)
      this.noticeTimer = null
    }
    this.generation++
    this.graph.detach()
    this.sessionOpen = false
    return this.enqueue(() => this.provider.close())
  }

  /**
   * 排队执行并吞掉失败。
   *
   * 调用方多数是 `void this.restart(...)`：让 rejection 冒出去只会变成
   * 未捕获异常，界面不会有任何反应。
   */
  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.chain.then(task, task)
    this.chain = run.catch((err: unknown) => {
      console.warn('[spectrum] 采集操作失败', err)
    })
    return this.chain
  }

  private async doRestart(): Promise<void> {
    if (this.disposed) return
    this.cancelPending()
    this.generation++
    this.graph.detach()
    this.sessionOpen = false
    await this.provider.close()
    await this.doStart()
  }

  private async doStart(): Promise<void> {
    if (this.disposed) return
    this.cancelPending()
    const generation = ++this.generation
    const abort = new AbortController()
    this.abort = abort
    this.setState('starting', null)
    // 上一次启动留下的会话必须先关掉：provider 是单实例，不能叠着开
    if (this.sessionOpen) {
      this.sessionOpen = false
      await this.provider.close()
    }

    try {
      const ctx = this.graph.context
      const node = await this.provider.open(ctx, this.sourceId, abort.signal)
      this.sessionOpen = true
      if (this.disposed || generation !== this.generation) {
        this.sessionOpen = false
        await this.provider.close()
        return
      }
      this.graph.attach(node)
      if (ctx.state !== 'running') {
        try {
          await ctx.resume()
        } catch {
          // 交给下面的状态判断
        }
      }
      if (ctx.state !== 'running') {
        this.graph.detach()
        this.sessionOpen = false
        await this.provider.close()
        this.setState('needs-gesture', '音频被系统挂起，点击窗口任意处恢复')
        return
      }
      this.retries = 0
      this.setState('running', null)
    } catch (err) {
      if (this.disposed || generation !== this.generation || abort.signal.aborted) return
      this.fail(err)
    }
  }

  selectSource(id: string | null): void {
    if (!this.provider.selectable || id === this.sourceId) return
    this.sourceId = id
    void this.restart('切换输入源')
  }

  /** 输出设备集合发生任何变化都重建：拔出、插入、默认设备切换都会走到这里 */
  async handleDeviceChange(): Promise<void> {
    const before = this.sources
    const firstLoad = !this.sourcesLoaded
    const after = await this.provider.listSources().catch(() => before)
    if (this.disposed) return
    this.sources = after
    this.sourcesLoaded = true
    // 首次拿到设备列表时还没有可比对的基线，只记录不重建
    if (firstLoad || fingerprint(before) === fingerprint(after)) {
      this.emit()
      return
    }
    const selectedGone = this.sourceId !== null && !after.some(source => source.id === this.sourceId)
    if (selectedGone) this.sourceId = null
    this.notify(selectedGone ? '所选输出设备已拔出，已切换到系统默认输出' : '音频输出设备已变化，已重新连接')
    await this.restart('设备变化')
  }

  notify(text: string, ms = 4000): void {
    this.notice = text
    if (this.noticeTimer !== null) clearTimeout(this.noticeTimer)
    this.noticeTimer = setTimeout(() => {
      this.noticeTimer = null
      this.notice = null
      this.emit()
    }, ms)
    this.emit()
  }

  private async recoverContext(): Promise<void> {
    try {
      await this.graph.resume()
    } catch {
      // 忽略，走下面的状态判断
    }
    if (this.disposed || this.graph.running) return
    this.setState('needs-gesture', '音频被系统挂起，点击窗口任意处恢复')
  }

  private fail(err: unknown): void {
    const kind = classifyError(err)
    const detail = err instanceof Error ? err.message : String(err)
    console.warn(
      `[spectrum] 采集失败 kind=${kind} name=${err instanceof Error ? err.name : '-'} detail=${detail}`
    )
    if (kind === 'aborted') return
    if (kind === 'gesture') {
      this.setState('needs-gesture', '需要先点击一次窗口，系统才允许捕获音频')
      return
    }
    if (kind === 'permission') {
      this.setState('error', '系统音频捕获被拒绝，请检查系统隐私设置后重试')
      return
    }
    if (kind === 'unsupported') {
      this.setState('error', '当前环境不支持系统音频捕获')
      return
    }
    if (kind === 'device-unavailable') {
      this.setState('error', '无法启动系统音频采集：输出设备格式不受支持，或系统音频组件异常')
      return
    }
    if (this.retries >= MAX_RETRIES) {
      this.setState('error', `无法捕获系统音频：${detail}`)
      return
    }
    const delay = BACKOFF_MS[this.retries] ?? 8000
    this.retries++
    this.setState('recovering', `正在重试（${delay / 1000} 秒后）`)
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      void this.start()
    }, delay)
  }

  private cancelPending(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    if (this.abort) {
      this.abort.abort()
      this.abort = null
    }
  }

  private setState(state: CaptureState, message: string | null): void {
    this.state = state
    this.message = message
    this.emit()
  }
}

function fingerprint(sources: AudioSourceInfo[]): string {
  let out = ''
  for (const source of sources) out += `${source.id}:${source.label}|`
  return out
}
