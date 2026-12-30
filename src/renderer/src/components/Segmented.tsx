import { useId } from 'react'

interface Props<T extends string> {
  label: string
  value: T
  options: Record<T, string>
  disabled?: boolean
  onChange(value: T): void
}

export function Segmented<T extends string>({ label, value, options, disabled, onChange }: Props<T>) {
  const name = useId()
  return (
    <fieldset className="segmented" disabled={disabled}>
      <legend className="visually-hidden">{label}</legend>
      {(Object.keys(options) as T[]).map((option) => (
        <label key={option}>
          <input type="radio" name={name} checked={option === value} onChange={() => onChange(option)} />
          <span>{options[option]}</span>
        </label>
      ))}
    </fieldset>
  )
}
