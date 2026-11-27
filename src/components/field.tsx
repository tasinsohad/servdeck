import type { InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'

const INPUT_CLASS = 'input'

type FieldProps = { label: string; name: string } & InputHTMLAttributes<HTMLInputElement>

export function Field({ label, name, type = 'text', className, ...rest }: FieldProps) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-neutral-700">{label}</span>
      <input name={name} type={type} className={className ?? INPUT_CLASS} {...rest} />
    </label>
  )
}

type TextAreaProps = { label: string; name: string } & TextareaHTMLAttributes<HTMLTextAreaElement>

export function TextArea({ label, name, className, rows = 3, ...rest }: TextAreaProps) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-neutral-700">{label}</span>
      <textarea name={name} rows={rows} className={className ?? INPUT_CLASS} {...rest} />
    </label>
  )
}

type SelectProps = {
  label: string
  name: string
  options: { value: string; label: string }[]
} & SelectHTMLAttributes<HTMLSelectElement>

export function Select({ label, name, options, className, ...rest }: SelectProps) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-neutral-700">{label}</span>
      <select name={name} className={className ?? INPUT_CLASS} {...rest}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

export function Checkbox({ label, name, defaultChecked }: { label: string; name: string; defaultChecked?: boolean }) {
  return (
    <label className="flex min-h-9 items-center gap-2.5 text-sm text-ink">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} />
      <span>{label}</span>
    </label>
  )
}
