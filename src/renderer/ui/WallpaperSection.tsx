import { useCallback, useEffect, useState } from 'react'
import type { WallpaperEntry } from '../../shared/ipc'
import { LIMITS } from '../../shared/settings'
import { Slider } from './controls/Slider'
import type { SectionProps } from './sections'
import { SectionHead } from './sections'

/**
 * 壁纸库。
 *
 * 用户上传壁纸的目的是**快速切换风格** —— 配不同形态的频谱。
 * 所以这里是一排缩略图：点一下就换、右上角可以删，
 * 而不是"选一张图"那种一次性操作。
 */
export function WallpaperSection({ settings, onPatch }: SectionProps) {
  const bg = settings.appearance.background
  const [items, setItems] = useState<WallpaperEntry[]>([])
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async (): Promise<void> => {
    const list = await window.spectrum.wallpaper.list()
    setItems(list)
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  /** 当前选中的壁纸是否还在库里（被删掉时不该继续高亮） */
  const currentPath = bg.customImage
  const current = items.find(i => i.path === currentPath) ?? null

  const pick = async (): Promise<void> => {
    setBusy(true)
    try {
      const entry = await window.spectrum.wallpaper.pick()
      if (entry) await refresh()
    } finally {
      setBusy(false)
    }
  }

  const select = (entry: WallpaperEntry): void => {
    onPatch({ appearance: { background: { customImage: entry.path } } })
  }

  const remove = async (entry: WallpaperEntry): Promise<void> => {
    setBusy(true)
    try {
      await window.spectrum.wallpaper.remove(entry.path)
      await refresh()
      // 删掉的正是当前这张：主进程已清空设置，这里同步一次避免残影
      if (currentPath === entry.path) {
        onPatch({ appearance: { background: { customImage: null } } })
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="section">
      <SectionHead
        title="壁纸"
        onReset={() => onPatch({ appearance: { background: { imageOpacity: 1 } } })}
      />

      <div className="wallpaper-grid">
        {/* 无壁纸：显式给一个「透明」选项，比"删光所有图"更直观 */}
        <button
          type="button"
          className={`wallpaper-thumb wallpaper-thumb--none${!currentPath ? ' is-active' : ''}`}
          aria-pressed={!currentPath}
          onClick={() => onPatch({ appearance: { background: { customImage: null } } })}
        >
          <span className="wallpaper-thumb__none-text">透明</span>
          <span className="wallpaper-thumb__label">不使用</span>
        </button>

        {items.map(entry => (
          <div
            key={entry.path}
            className={`wallpaper-thumb${entry.path === currentPath ? ' is-active' : ''}`}
          >
            <button
              type="button"
              className="wallpaper-thumb__hit"
              aria-pressed={entry.path === currentPath}
              onClick={() => select(entry)}
              title={entry.name}
            >
              <img className="wallpaper-thumb__img" src={entry.dataUrl} alt={entry.name} />
            </button>
            <button
              type="button"
              className="wallpaper-thumb__remove"
              title="删除这张壁纸"
              disabled={busy}
              onClick={() => void remove(entry)}
            >
              ×
            </button>
          </div>
        ))}

        <button
          type="button"
          className="wallpaper-thumb wallpaper-thumb--add"
          disabled={busy}
          onClick={() => void pick()}
        >
          <span className="wallpaper-thumb__plus">+</span>
          <span className="wallpaper-thumb__label">添加</span>
        </button>
      </div>

      <Slider
        label="壁纸不透明度"
        value={Math.round(bg.imageOpacity * 100)}
        min={LIMITS.backgroundOpacity.min * 100}
        max={LIMITS.backgroundOpacity.max * 100}
        step={1}
        display={`${Math.round(bg.imageOpacity * 100)}%`}
        disabled={!current}
        onChange={v => onPatch({ appearance: { background: { imageOpacity: v / 100 } } })}
      />
    </section>
  )
}
