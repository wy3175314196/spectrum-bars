interface ColorFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
}

export function ColorField({ label, value, onChange }: ColorFieldProps) {
  return (
    <label className="field field--row" data-label={label.toLowerCase()}>
      <span className="field__label">{label}</span>
      <span className="field__color">
        <code>{value.toUpperCase()}</code>
        <input type="color" value={value} onChange={event => onChange(event.currentTarget.value)} />
      </span>
    </label>
  )
}

interface SwitchFieldProps {
  label: string
  hint?: string
  checked: boolean
  onChange: (checked: boolean) => void
  /** 当前形态下该特效不适用：置灰并阻止切换 */
  disabled?: boolean
}

export function SwitchField({ label, hint, checked, onChange, disabled }: SwitchFieldProps) {
  return (
    <div className={`field field--row${disabled ? ' is-disabled' : ''}`}>
      <span className="field__label">
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`switch${checked ? ' is-on' : ''}`}
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
      >
        <span className="switch__thumb" />
      </button>
    </div>
  )
}

export interface SelectOption<T extends string> {
  value: T
  label: string
  disabled?: boolean
}

interface SelectFieldProps<T extends string> {
  label: string
  value: T
  options: SelectOption<T>[]
  hint?: string
  onChange: (value: T) => void
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  hint,
  onChange
}: SelectFieldProps<T>) {
  return (
    <label className="field" data-label={label.toLowerCase()}>
      <span className="field__label">{label}</span>
      <select
        className="field__select"
        value={value}
        onChange={event => onChange(event.currentTarget.value as T)}
      >
        {options.map(option => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      {hint && <small className="field__hint">{hint}</small>}
    </label>
  )
}
