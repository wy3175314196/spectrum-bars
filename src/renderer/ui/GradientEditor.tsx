import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react'
import { useMemo, useRef, useState } from 'react'
import type { PaletteId } from '../../shared/settings'
import { mixHexColor, PALETTES, STOP_LIMITS } from '../../shared/settings'

/** 合法的 #rrggbb */
const HEX = /^#[0-9a-fA-F]{6}$/

/** 是否是合法的 #rrggbb 颜色 */
export function isValidHex(value: string): boolean {
  return HEX.test(value)
}

/**
 * 规整用户输入的 HEX。
 *
 * 允许省略 #、允许大写；位数不对就返回 null，调用方据此忽略这次输入。
 */
export function normalizeHex(value: string): string | null {
  const raw = value.trim().toLowerCase()
  const body = raw.startsWith('#') ? raw.slice(1) : raw
  if (!/^[0-9a-f]{6}$/.test(body)) return null
  return `#${body}`
}

/** 反转色标顺序 */
export function reverseStops(stops: readonly string[]): string[] {
  return [...stops].reverse()
}

/**
 * 把色标收进合法区间。
 *
 * 配置可能来自旧版本或者被手改过：颜色必须是合法 #rrggbb，
 * 数量也必须在 STOP_LIMITS 之内，不然渐变根本画不出来。
 */
export function clampStops(stops: readonly string[]): string[] {
  const valid = stops.filter(isValidHex)
  const out = (valid.length > 0 ? valid : ['#ffffff']).slice(0, STOP_LIMITS.max)
  while (out.length < STOP_LIMITS.min) out.push(out[out.length - 1])
  return out
}

/** 在指定位置插入一个色标 */
export function insertStop(stops: readonly string[], index: number, color: string): string[] {
  const out = [...stops]
  out.splice(Math.min(Math.max(index, 0), out.length), 0, color)
  return out
}

/** 删掉指定位置的色标 */
export function removeStop(stops: readonly string[], index: number): string[] {
  return stops.filter((_, i) => i !== index)
}

/** 把某个色标移动到新位置 */
export function moveStop<T>(items: readonly T[], from: number, to: number): T[] {
  const out = [...items]
  if (from < 0 || from >= out.length) return out
  const target = Math.min(Math.max(to, 0), out.length - 1)
  const [item] = out.splice(from, 1)
  out.splice(target, 0, item)
  return out
}

/** HSL 分区：返回该色相下的 rgb 三元组 */
function sector(hue: number, c: number, x: number): [number, number, number] {
  if (hue < 60) return [c, x, 0]
  if (hue < 120) return [x, c, 0]
  if (hue < 180) return [0, c, x]
  if (hue < 240) return [0, x, c]
  if (hue < 300) return [x, 0, c]
  return [c, 0, x]
}

/** HSL 转 #rrggbb */
export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360
  const sat = Math.min(100, Math.max(0, s)) / 100
  const light = Math.min(100, Math.max(0, l)) / 100
  const c = (1 - Math.abs(2 * light - 1)) * sat
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1))
  const m = light - c / 2
  const [r, g, b] = sector(hue, c, x)
  const part = (v: number): string =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`
}

/**
 * 随机生成一套和谐配色。
 *
 * 色相在一个跨度上等距旋转，饱和度往下、亮度往上各走一条渐变，
 * 出来的颜色既拉开了差别又不会互相打架。
 * 给了 baseHue 就完全确定，方便复现同一套配色。
 */
export function randomHarmony(count: number, baseHue?: number): string[] {
  const wanted = Number.isFinite(count) ? Math.trunc(count) : STOP_LIMITS.min
  const n = Math.min(STOP_LIMITS.max, Math.max(STOP_LIMITS.min, wanted))
  const hue = baseHue ?? Math.random() * 360
  const span = baseHue === undefined ? 60 + Math.random() * 120 : 90
  const sat = baseHue === undefined ? 62 + Math.random() * 22 : 78
  const light = baseHue === undefined ? 40 + Math.random() * 14 : 46
  const out: string[] = []
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? i / (n - 1) : 0
    out.push(hslToHex(hue + span * t, sat - 12 * t, light + 20 * t))
  }
  return out
}

/** 渐变条用的 CSS 背景 */
export function gradientCss(stops: readonly string[]): string {
  const list = stops.length > 0 ? stops : ['#ffffff']
  return `linear-gradient(90deg, ${list.join(', ')})`
}

/** 点击位置（0..1）落在哪两个色标之间，返回插入下标 */
export function insertionIndex(count: number, ratio: number): number {
  if (count <= 0) return 0
  const r = Math.min(1, Math.max(0, ratio))
  if (r <= 0) return 0
  if (r >= 1) return count
  const step = 1 / (count - 1)
  return Math.min(count, Math.floor(r / step) + 1)
}

/** 新色标的颜色：取落点两侧颜色的插值 */
export function insertedColor(stops: readonly string[], ratio: number): string {
  if (stops.length === 0) return '#ffffff'
  if (stops.length === 1) return stops[0]
  const r = Math.min(1, Math.max(0, ratio))
  const pos = r * (stops.length - 1)
  const left = Math.min(stops.length - 2, Math.floor(pos))
  return mixHexColor(stops[left], stops[left + 1], pos - left)
}

export interface GradientEditorProps {
  /** 当前色标，从左到右均布 */
  stops: string[]
  /** 当前调色板 id；手动改色后是 custom */
  palette: PaletteId
  /** 变更回调：没带的字段保持原样 */
  onChange: (next: { palette: PaletteId; stops: string[]; edge?: string }) => void
}

export function GradientEditor({ stops, palette, onChange }: GradientEditorProps): React.ReactElement {
  const safeStops = useMemo(() => clampStops(stops), [stops])
  const [selected, setSelected] = useState(0)
  /** 拖拽中的重排，存的是色标下标；null 表示没在拖 */
  const [draft, setDraft] = useState<number[] | null>(null)
  /** HEX 输入框的临时内容，只对当前选中的色标有效 */
  const [hexDraft, setHexDraft] = useState<{ index: number; text: string } | null>(null)
  const draftRef = useRef<number[] | null>(null)
  const dragRef = useRef<{ index: number; pointerId: number } | null>(null)
  const trackRef = useRef<HTMLDivElement>(null)

  /**
   * 手柄的稳定身份：颜色 + 同色出现的序号。
   *
   * 不用数组下标当 key —— 色标会被拖动重排，下标不是它的身份。
   * 同色也不会撞 key，因为序号把重名区分开了。
   */
  const handles = useMemo(() => {
    const seen = new Map<string, number>()
    return safeStops.map((color, index) => {
      const times = seen.get(color) ?? 0
      seen.set(color, times + 1)
      return { color, index, key: `${color}-${times}` }
    })
  }, [safeStops])

  const activeIndex = Math.min(selected, safeStops.length - 1)
  const activeColor = safeStops[activeIndex] ?? '#ffffff'
  const order = draft ?? safeStops.map((_, i) => i)
  /** 预览条用的颜色顺序：拖拽时跟着草稿走，松手前就能看出结果 */
  const colors = order.map(i => safeStops[i] ?? '#ffffff')
  const hexText = hexDraft && hexDraft.index === activeIndex ? hexDraft.text : activeColor

  /** 手动改色：调色板随之变成 custom */
  const commit = (next: string[]): void => {
    onChange({ palette: 'custom', stops: clampStops(next) })
  }

  const setStopColor = (index: number, color: string): void => {
    const next = [...safeStops]
    next[index] = color
    commit(next)
  }

  /** 拖拽期间只改本地顺序，松手才写回设置 */
  const applyDraft = (next: number[] | null): void => {
    draftRef.current = next
    setDraft(next)
  }

  const onHexInput = (value: string): void => {
    setHexDraft({ index: activeIndex, text: value })
    const normalized = normalizeHex(value)
    if (!normalized) return
    setStopColor(activeIndex, normalized)
  }

  /** 点渐变条空白处：在对应位置插一个色标，颜色取两侧的插值 */
  const onBarClick = (event: ReactMouseEvent<HTMLButtonElement>): void => {
    if (safeStops.length >= STOP_LIMITS.max) return
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = (event.clientX - rect.left) / rect.width
    const index = insertionIndex(safeStops.length, ratio)
    commit(insertStop(safeStops, index, insertedColor(safeStops, ratio)))
    setSelected(index)
    setHexDraft(null)
  }

  const onHandlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>, index: number): void => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = { index, pointerId: event.pointerId }
    applyDraft(safeStops.map((_, i) => i))
    setSelected(index)
    setHexDraft(null)
  }

  /** 按指针落点算出目标下标 */
  const onHandlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const track = trackRef.current
    if (!track) return
    const rect = track.getBoundingClientRect()
    if (rect.width <= 0) return
    const ratio = (event.clientX - rect.left) / rect.width
    const count = safeStops.length
    const target = count > 1 ? Math.round(ratio * (count - 1)) : 0
    const base = draftRef.current ?? safeStops.map((_, i) => i)
    const from = base.indexOf(drag.index)
    if (from < 0 || from === target) return
    applyDraft(moveStop(base, from, target))
  }

  /** 松手：把落定的顺序写回设置 */
  const onHandlePointerUp = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    const landed = draftRef.current
    applyDraft(null)
    if (!landed) return
    commit(landed.map(i => safeStops[i] ?? '#ffffff'))
    const index = landed.indexOf(drag.index)
    setSelected(Math.max(index, 0))
  }

  /** 拖拽被打断：丢掉这次重排 */
  const onHandlePointerCancel = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    applyDraft(null)
  }

  const onReverse = (): void => {
    commit(reverseStops(safeStops))
    setSelected(safeStops.length - 1 - activeIndex)
  }

  const onRandom = (): void => {
    commit(randomHarmony(safeStops.length))
    setSelected(0)
    setHexDraft(null)
  }

  const onAdd = (): void => {
    if (safeStops.length >= STOP_LIMITS.max) return
    const next = insertStop(safeStops, safeStops.length, insertedColor(safeStops, 1))
    commit(next)
    setSelected(next.length - 1)
    setHexDraft(null)
  }

  const onDelete = (): void => {
    if (safeStops.length <= STOP_LIMITS.min) return
    commit(removeStop(safeStops, activeIndex))
    setSelected(Math.min(activeIndex, safeStops.length - 2))
    setHexDraft(null)
  }

  const onHandleDelete = (index: number): void => {
    if (safeStops.length <= STOP_LIMITS.min) return
    commit(removeStop(safeStops, index))
    setSelected(Math.min(index, safeStops.length - 2))
    setHexDraft(null)
  }

  /** 套用内置调色板：色标与边缘色一起换 */
  const applyPalette = (target: (typeof PALETTES)[number]): void => {
    onChange({ palette: target.id, stops: [...target.stops], edge: target.edge })
    setSelected(0)
    setHexDraft(null)
  }

  const barTitle =
    safeStops.length >= STOP_LIMITS.max ? `色标已满（最多 ${STOP_LIMITS.max} 个）` : '点击空白处插入一个色标'

  return (
    <div className="gradient-editor">
      <div className="gradient-editor__preview">
        <button
          type="button"
          className="gradient-editor__bar"
          style={{ background: gradientCss(colors) }}
          title={barTitle}
          disabled={safeStops.length >= STOP_LIMITS.max}
          onClick={onBarClick}
        />
        <div className="gradient-editor__handles" ref={trackRef}>
          {handles.map(handle => {
            const position = order.indexOf(handle.index)
            const percent = safeStops.length > 1 ? (position / (safeStops.length - 1)) * 100 : 50
            return (
              <button
                key={handle.key}
                type="button"
                className={`gradient-editor__handle${handle.index === activeIndex ? ' is-active' : ''}`}
                style={{
                  left: `${percent}%`,
                  background: handle.color,
                  touchAction: 'none',
                  userSelect: 'none'
                }}
                title={`色标 ${handle.index + 1} · ${handle.color}（拖动排序，双击删除）`}
                aria-label={`色标 ${handle.index + 1}`}
                aria-pressed={handle.index === activeIndex}
                onPointerDown={event => onHandlePointerDown(event, handle.index)}
                onPointerMove={onHandlePointerMove}
                onPointerUp={onHandlePointerUp}
                onPointerCancel={onHandlePointerCancel}
                onClick={() => {
                  setSelected(handle.index)
                  setHexDraft(null)
                }}
                onDoubleClick={() => onHandleDelete(handle.index)}
              />
            )
          })}
        </div>
      </div>
      <div className="gradient-editor__panel">
        <div className="gradient-editor__color">
          <input
            type="color"
            className="gradient-editor__picker"
            aria-label="选中色标的颜色"
            value={activeColor}
            onChange={event => {
              setStopColor(activeIndex, event.currentTarget.value)
              setHexDraft(null)
            }}
          />
          <input
            type="text"
            className="gradient-editor__hex"
            aria-label="HEX 色值"
            spellCheck={false}
            value={hexText}
            onChange={event => onHexInput(event.currentTarget.value)}
          />
        </div>
        <span className="gradient-editor__meta">
          色标 {activeIndex + 1} / {safeStops.length}
        </span>
        <div className="gradient-editor__tools">
          <button type="button" className="gradient-editor__tool" onClick={onReverse} title="反转左右顺序">
            反转
          </button>
          <button
            type="button"
            className="gradient-editor__tool"
            onClick={onRandom}
            title="随机生成一套和谐配色"
          >
            随机
          </button>
          <button
            type="button"
            className="gradient-editor__tool"
            onClick={onAdd}
            disabled={safeStops.length >= STOP_LIMITS.max}
            title="在末尾追加一个色标"
          >
            + 色标
          </button>
          <button
            type="button"
            className="gradient-editor__tool"
            onClick={onDelete}
            disabled={safeStops.length <= STOP_LIMITS.min}
            title="删除当前色标"
          >
            删除
          </button>
        </div>
      </div>
      <div className="gradient-editor__palettes">
        {PALETTES.map(item => (
          <button
            key={item.id}
            type="button"
            className={`gradient-editor__palette${palette === item.id ? ' is-active' : ''}`}
            title={item.name}
            aria-pressed={palette === item.id}
            style={{ background: gradientCss(item.stops) }}
            onClick={() => applyPalette(item)}
          />
        ))}
      </div>
      <span className="gradient-editor__hint">
        拖动色块可排序，双击色块可删除；点渐变条空白处可在对应位置插入色标
      </span>
    </div>
  )
}
