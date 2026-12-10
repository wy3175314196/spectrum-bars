import { useSyncExternalStore } from 'react'
import type { AppSettings, SettingsPatch } from '../../shared/settings'
import { mergeSettings } from '../../shared/settings'

type Listener = () => void

/**
 * 设置的渲染进程侧镜像：主进程是权威来源，这里负责即时反馈。
 * 拖动滑块时先本地乐观更新，再通过 IPC 落盘；主进程广播回来后对齐。
 */
export class SettingsStore {
  private current: AppSettings
  /** 最近一次确认已落盘的快照：保存失败时回退到它，而不是回退到乐观值 */
  private saved: AppSettings
  private readonly listeners = new Set<Listener>()
  private readonly off: () => void
  /** patch 串行发送：并发在途时，晚到的旧应答会盖掉更新的乐观值，滑块会往回跳 */
  private queue: Promise<void> = Promise.resolve()
  /** 已乐观更新但还没落盘的 patch 数；大于 0 时收到的权威状态都是过期的 */
  private pending = 0

  constructor(initial: AppSettings) {
    this.current = initial
    this.saved = initial
    this.off = window.spectrum.settings.onChange(next => this.apply(next))
  }

  get = (): AppSettings => this.current

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  patch(patch: SettingsPatch): Promise<void> {
    this.set(mergeSettings(this.current, patch))
    this.pending++
    this.queue = this.queue.then(() => this.send(patch))
    return this.queue
  }

  dispose(): void {
    this.off()
    this.listeners.clear()
  }

  private async send(patch: SettingsPatch): Promise<void> {
    try {
      const next = await window.spectrum.settings.patch(patch)
      this.saved = next
      this.pending--
      // 后面还有在途 patch：本地乐观值更新，这份应答已经过期，套上去会让滑块往回跳
      if (this.pending === 0) this.set(next)
    } catch (err) {
      console.error('[settings] 保存失败，已恢复为已保存的值', err)
      this.pending--
      const restored = await window.spectrum.settings.get().catch(() => this.saved)
      this.saved = restored
      if (this.pending === 0) this.set(restored)
    }
  }

  /** 主进程广播来的权威状态 */
  private apply(next: AppSettings): void {
    if (this.pending > 0) return
    this.set(next)
  }

  private set(next: AppSettings): void {
    if (next === this.current) return
    /*
     * 内容相同就只换引用、不通知。
     *
     * 一次 patch 会把同一份内容投递两次（主进程广播 + invoke 应答），
     * 再加上乐观更新，拖一下滑块原本要整棵树重渲染三次。
     */
    if (JSON.stringify(next) === JSON.stringify(this.current)) {
      this.current = next
      return
    }
    this.current = next
    for (const listener of this.listeners) listener()
  }
}

export function useSettings(store: SettingsStore): AppSettings {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}
