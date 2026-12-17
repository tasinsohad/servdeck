import type { InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { banglaEnabled } from '@/lib/languages'

const INPUT_CLASS = 'input'

type FieldProps = { label: string; name: string } & InputHTMLAttributes<HTMLInputElement>

/**
 * A Bangla field (lang="bn") when Bangla is not offered (src/lib/languages.ts): not shown, but its value still goes
 * with the form, so a saved Bangla name is kept.
 */
function hiddenBangla(name: string, lang: string | undefined, value: unknown) {
  if (lang !== 'bn' || banglaEnabled()) return null
  return <input type="hidden" name={name} value={value == null ? '' : String(value)} />
}

export function Field({ label, name, type = 'text', className, ...rest }: FieldProps) {
  const hidden = hiddenBangla(name, rest.lang, rest.value ?? rest.defaultValue)
  if (hidden) return hidden
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-neutral-700">{label}</span>
      <input name={name} type={type} className={className ?? INPUT_CLASS} {...rest} />
    </label>
  )
}

type TextAreaProps = { label: string; name: string } & TextareaHTMLAttributes<HTMLTextAreaElement>

export function TextArea({ label, name, className, rows = 3, ...rest }: TextAreaProps) {
  const hidden = hiddenBangla(name, rest.lang, rest.value ?? rest.defaultValue)
  if (hidden) return hidden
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
