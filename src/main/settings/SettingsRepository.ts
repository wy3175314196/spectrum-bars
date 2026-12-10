import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import type { AppSettings, SettingsPatch } from '../../shared/settings'
import { DEFAULT_SETTINGS, mergeSettings } from '../../shared/settings'
import { parseSettings } from '../../shared/settingsSchema'

const WRITE_DEBOUNCE_MS = 300

type Listener = (settings: AppSettings) => void

/** 只比较 patch 涉及的顶层项：整份设置序列化一次要几十微秒，滑块拖动时每秒几十次 */
function hasChange(before: AppSettings, after: AppSettings, patch: SettingsPatch): boolean {
  const current = before as unknown as Record<string, unknown>
  const next = after as unknown as Record<string, unknown>
  for (const key of Object.keys(patch)) {
    if (JSON.stringify(next[key]) !== JSON.stringify(current[key])) return true
  }
  return false
}

/** 设置的唯一权威来源：内存快照 + userData/settings.json 落盘 */
export class SettingsRepository {
  private readonly file = join(app.getPath('userData'), 'settings.json')
  private cache: AppSettings = DEFAULT_SETTINGS
  private timer: NodeJS.Timeout | null = null
  private readonly listeners = new Set<Listener>()

  constructor() {
    this.cache = this.load()
  }

  get(): AppSettings {
    return this.cache
  }

  patch(patch: SettingsPatch): AppSettings {
    if (typeof patch !== 'object' || patch === null) return this.cache
    const merged = mergeSettings(this.cache, patch)
    // patch 里没有任何一项真的改动就到此为止：拖滑块时大量 tick 落在同一档上，
    // 白跑一遍全量校验（预设列表最贵）没有任何意义
    if (!hasChange(this.cache, merged, patch)) return this.cache
    // 预设是整份设置里最贵的部分，patch 没碰它就沿用已校验的那份
    const next = parseSettings(merged, patch.presets ? undefined : this.cache.presets)
    if (JSON.stringify(next) === JSON.stringify(this.cache)) return this.cache
    this.cache = next
    this.scheduleWrite()
    for (const listener of this.listeners) listener(next)
    return next
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** 立即落盘（退出前调用） */
  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.write()
  }

  private scheduleWrite(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      this.write()
    }, WRITE_DEBOUNCE_MS)
  }

  private load(): AppSettings {
    if (!existsSync(this.file)) return DEFAULT_SETTINGS
    try {
      return parseSettings(JSON.parse(readFileSync(this.file, 'utf8')))
    } catch (err) {
      console.warn('[settings] 读取失败，改用默认值', err)
      try {
        copyFileSync(this.file, `${this.file}.bad`)
      } catch {
        // 备份失败不影响启动
      }
      return DEFAULT_SETTINGS
    }
  }

  private write(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, JSON.stringify(this.cache, null, 2), 'utf8')
      renameSync(tmp, this.file)
    } catch (err) {
      console.error('[settings] 写入失败', err)
    }
  }
}
