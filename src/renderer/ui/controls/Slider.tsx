import { useCallback, useRef, useState } from 'react'

interface SliderProps {
  label: string
  value: number
  min: number
  max: number
  step: number
  display: string
  /** 当前档位不使用该参数时禁用，避免用户以为拖动有效果 */
  disabled?: boolean
  /**
   * 双击标签时恢复的值。
   * 不给就不启用双击还原，避免用户误以为所有滑块都能双击。
   */
  defaultValue?: number
  onChange: (value: number) => void
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  display,
  disabled,
  defaultValue,
  onChange
}: SliderProps) {
  const [dragging, setDragging] = useState(false)
  const fillRef = useRef<HTMLDivElement>(null)

  const ratio = max > min ? (value - min) / (max - min) : 0
  const percent = Math.max(0, Math.min(1, ratio)) * 100

  /*
   * 拖动中标记：只改视觉，不改数值。
   *
   * 手感的关键是「按下立刻有反馈」—— 滑块颜色变亮、
   * 数值变成强调色，让人确认自己抓住了它。
   * 用 pointer 事件而不是 change，因为 range 的 change 在拖动过程中不触发。
   */
  const onPointerDown = useCallback(() => {
    if (!disabled) setDragging(true)
  }, [disabled])

  const onPointerUp = useCallback(() => setDragging(false), [])

  const onDoubleClick = useCallback(() => {
    if (disabled || defaultValue === undefined) return
    onChange(defaultValue)
  }, [disabled, defaultValue, onChange])

  const canReset = defaultValue !== undefined && !disabled && value !== defaultValue

  return (
    <label
      className={`field${disabled ? ' is-disabled' : ''}${dragging ? ' is-dragging' : ''}`}
      data-label={label.toLowerCase()}
    >
      <span className="field__head">
        {canReset ? (
          <button
            type="button"
            className="field__label is-resettable"
            onClick={onDoubleClick}
            title={`点击恢复默认值 ${defaultValue}`}
          >
            {label}
          </button>
        ) : (
          <span className="field__label">{label}</span>
        )}
        <output className="field__value">{display}</output>
      </span>
      <span className="field__track">
        {/* 已填充部分：让"拖到哪了"一眼可见，不用靠刻度猜 */}
        <span className="field__fill" ref={fillRef} style={{ width: `${percent}%` }} />
        <input
          className="field__range"
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={event => onChange(event.currentTarget.valueAsNumber)}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          // 键盘操作后也要清掉拖动态，否则松开鼠标前焦点变化会残留高亮
          onBlur={onPointerUp}
        />
      </span>
    </label>
  )
}

interface LogSliderProps {
  label: string
  value: number
  min: number
  max: number
  defaultValue?: number
  onChange: (value: number) => void
}

/** 对数刻度滑块：频率范围跨几个数量级，线性滑块低频段几乎无法调节 */
export function LogSlider({ label, value, min, max, defaultValue, onChange }: LogSliderProps) {
  const span = Math.log(max / min)
  const clamped = Math.min(max, Math.max(min, value))
  const position = Math.log(clamped / min) / span
  const toHz = (t: number): number => Math.round(min * Math.exp(span * t))
  return (
    <Slider
      label={label}
      value={position}
      min={0}
      max={1}
      step={0.001}
      display={formatHz(value)}
      defaultValue={defaultValue === undefined ? undefined : Math.log(defaultValue / min) / span}
      onChange={t => onChange(toHz(t))}
    />
  )
}

export function formatHz(hz: number): string {
  if (hz < 1000) return `${Math.round(hz)} Hz`
  const khz = hz / 1000
  return `${khz >= 10 ? khz.toFixed(0) : khz.toFixed(1)} kHz`
}
