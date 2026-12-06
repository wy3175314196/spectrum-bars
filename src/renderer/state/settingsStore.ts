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
  private readonly listeners = new Set<Listener>()
  private readonly off: () => void

  constructor(initial: AppSettings) {
    this.current = initial
    this.off = window.spectrum.settings.onChange(next => this.set(next))
  }

  get = (): AppSettings => this.current

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async patch(patch: SettingsPatch): Promise<void> {
    this.set(mergeSettings(this.current, patch))
    try {
      this.set(await window.spectrum.settings.patch(patch))
    } catch (err) {
      console.error('[settings] 保存失败，已恢复为已保存的值', err)
      const saved = await window.spectrum.settings.get().catch(() => this.current)
      this.set(saved)
    }
  }

  dispose(): void {
    this.off()
    this.listeners.clear()
  }

  private set(next: AppSettings): void {
    if (next === this.current) return
    this.current = next
    for (const listener of this.listeners) listener()
  }
}

export function useSettings(store: SettingsStore): AppSettings {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}
