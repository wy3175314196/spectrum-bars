import type { AudioSourceInfo } from '../../shared/status'
import type { CaptureProvider } from './CaptureProvider'
import { classifyError } from './errors'

/**
 * 优先用主方案，失败时整体切到回退方案（之后的枚举、启停都走回退方案）。
 * 取消（aborted）不算失败，直接向上抛。
 */
export class FallbackCaptureProvider implements CaptureProvider {
  private active: CaptureProvider
  private endedListener: (() => void) | null = null

  constructor(
    private readonly primary: CaptureProvider,
    private readonly fallback: CaptureProvider
  ) {
    this.active = primary
  }

  get id(): CaptureProvider['id'] {
    return this.active.id
  }

  get selectable(): boolean {
    return this.active.selectable
  }

  onEnded(listener: () => void): void {
    this.endedListener = listener
    this.active.onEnded(listener)
  }

  listSources(): Promise<AudioSourceInfo[]> {
    return this.active.listSources()
  }

  async open(ctx: AudioContext, sourceId: string | null, signal: AbortSignal): Promise<AudioNode> {
    if (this.active === this.primary) {
      try {
        return await this.primary.open(ctx, sourceId, signal)
      } catch (err) {
        if (classifyError(err) === 'aborted') throw err
        console.warn('[spectrum] 原生采集不可用，回退到 Electron 内置 loopback', err)
        await this.primary.close().catch(() => undefined)
        this.active = this.fallback
        if (this.endedListener) this.fallback.onEnded(this.endedListener)
      }
    }
    return this.active.open(ctx, this.active.selectable ? sourceId : null, signal)
  }

  close(): Promise<void> {
    return this.active.close()
  }
}
