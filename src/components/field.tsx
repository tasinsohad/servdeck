import type { InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'

const INPUT_CLASS = 'w-full rounded-md border border-neutral-300 px-3 py-2'

type FieldProps = { label: string; name: string } & InputHTMLAttributes<HTMLInputElement>

export function Field({ label, name, type = 'text', className, ...rest }: FieldProps) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      <input name={name} type={type} className={className ?? INPUT_CLASS} {...rest} />
    </label>
  )
}

type TextAreaProps = { label: string; name: string } & TextareaHTMLAttributes<HTMLTextAreaElement>

export function TextArea({ label, name, className, rows = 3, ...rest }: TextAreaProps) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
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
      <span className="mb-1 block text-sm font-medium">{label}</span>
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
    <label className="flex items-center gap-2">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} />
      <span>{label}</span>
    </label>
  )
}
