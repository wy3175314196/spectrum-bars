import { useState } from 'react'
import type { PresetEntry, SettingsPatch } from '../../shared/settings'
import {
  cloneAppearance,
  createPreset,
  mergePresetList,
  PRESET_LIMITS,
  SHAPE_LABELS
} from '../../shared/settings'
import type { SectionProps } from './sections'
import { SectionHead } from './sections'

/**
 * 预设分区：把当前外观存成一套可随时切回的风格，并支持导出/导入。
 *
 * 主题是「程序内置的一套」，预设是「你自己存的一套」。
 * 两者共用同一份外观数据，区别只在来源：主题不能删改，预设完全由用户掌握。
 */
export function PresetSection({ settings, onPatch }: SectionProps): React.ReactElement {
  const [name, setName] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const presets = settings.presets
  const full = presets.list.length >= PRESET_LIMITS.listMax

  const patch = (next: SettingsPatch): void => {
    onPatch(next)
  }

  const save = (): void => {
    const fallback = `预设 ${presets.list.length + 1}`
    const entry = createPreset(name.trim() || fallback, settings.appearance)
    patch({ presets: { list: mergePresetList(presets.list, [entry]), activeId: entry.id } })
    setName('')
    setNote(`已保存「${entry.name}」`)
  }

  const apply = (entry: PresetEntry): void => {
    // 深拷贝：之后调当前外观不该改动已保存的预设
    patch({ appearance: cloneAppearance(entry.appearance), presets: { activeId: entry.id } })
    setNote(`已套用「${entry.name}」`)
  }

  const remove = (entry: PresetEntry): void => {
    patch({
      presets: {
        list: presets.list.filter(p => p.id !== entry.id),
        activeId: presets.activeId === entry.id ? null : presets.activeId
      }
    })
    if (renaming === entry.id) setRenaming(null)
    setNote(`已删除「${entry.name}」`)
  }

  const commitRename = (entry: PresetEntry, next: string): void => {
    const trimmed = next.trim().slice(0, PRESET_LIMITS.nameMax)
    setRenaming(null)
    if (trimmed.length === 0 || trimmed === entry.name) return
    patch({
      presets: {
        list: presets.list.map(p => (p.id === entry.id ? { ...p, name: trimmed } : p)),
        activeId: presets.activeId
      }
    })
  }

  const exportAll = async (): Promise<void> => {
    setBusy(true)
    try {
      const path = await window.spectrum.presets.exportAll()
      setNote(path ? `已导出到 ${path}` : '已取消导出')
    } finally {
      setBusy(false)
    }
  }

  const importAll = async (): Promise<void> => {
    setBusy(true)
    try {
      const incoming = await window.spectrum.presets.importAll()
      if (incoming.length === 0) {
        setNote('没有读到可用的预设（文件格式不对或已取消）')
        return
      }
      patch({ presets: { list: mergePresetList(presets.list, incoming) } })
      setNote(`已导入 ${incoming.length} 套预设`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="section">
      <SectionHead title="预设" />

      <div className="preset-save">
        <input
          className="preset-save__input"
          type="text"
          maxLength={PRESET_LIMITS.nameMax}
          placeholder="给这套外观起个名字"
          value={name}
          onChange={event => setName(event.currentTarget.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !full) save()
          }}
        />
        <button type="button" className="preset-save__btn" disabled={full} onClick={save}>
          保存当前外观
        </button>
      </div>
      <p className="field__hint">
        预设只存外观（形态、配色、背景、特效、粒子），不含音频与歌词设置。
        {full ? ` 已达上限 ${PRESET_LIMITS.listMax} 套，先删掉一套再存。` : ''}
      </p>

      {presets.list.length === 0 ? (
        <div className="preset-empty">
          还没有预设。调好一套满意的外观后点「保存当前外观」，之后随时切回来。
        </div>
      ) : (
        <div className="preset-list">
          {presets.list.map(entry => {
            const a = entry.appearance
            const active = presets.activeId === entry.id
            return (
              <div key={entry.id} className={`preset-card${active ? ' is-active' : ''}`}>
                <button
                  type="button"
                  className="preset-card__hit"
                  title={`套用「${entry.name}」`}
                  onClick={() => apply(entry)}
                >
                  <span
                    className="preset-card__bar"
                    style={{ background: `linear-gradient(90deg, ${a.gradient.stops.join(', ')})` }}
                  />
                  <span className="preset-card__meta">
                    <span className="preset-card__name">
                      {renaming === entry.id ? (
                        <input
                          className="preset-card__rename"
                          // 回调 ref 只在挂载时跑一次：出现即聚焦，但不触发 a11y 的 autoFocus 规则
                          ref={el => {
                            if (el) el.focus()
                          }}
                          defaultValue={entry.name}
                          maxLength={PRESET_LIMITS.nameMax}
                          onClick={event => event.stopPropagation()}
                          onKeyDown={event => {
                            if (event.key === 'Enter') commitRename(entry, event.currentTarget.value)
                            if (event.key === 'Escape') setRenaming(null)
                          }}
                          onBlur={event => commitRename(entry, event.currentTarget.value)}
                        />
                      ) : (
                        entry.name
                      )}
                    </span>
                    <span className="preset-card__sub">
                      {SHAPE_LABELS[a.shape]} · {a.background.stage === 'none' ? '透明背景' : '自带底色'}
                      {active ? ' · 使用中' : ''}
                    </span>
                  </span>
                </button>
                <div className="preset-card__actions">
                  <button type="button" className="preset-card__act" onClick={() => setRenaming(entry.id)}>
                    改名
                  </button>
                  <button
                    type="button"
                    className="preset-card__act preset-card__act--danger"
                    onClick={() => remove(entry)}
                  >
                    删除
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="preset-io">
        <button type="button" className="toast__action" disabled={busy} onClick={() => void exportAll()}>
          导出全部为文件
        </button>
        <button type="button" className="toast__action" disabled={busy} onClick={() => void importAll()}>
          从文件导入
        </button>
      </div>
      {note && <p className="preset-note">{note}</p>}
    </section>
  )
}
