import type { InputHTMLAttributes } from 'react'

type FieldProps = { label: string; name: string } & InputHTMLAttributes<HTMLInputElement>

export function Field({ label, name, type = 'text', className, ...rest }: FieldProps) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      <input
        name={name}
        type={type}
        className={className ?? 'w-full rounded-md border border-neutral-300 px-3 py-2'}
        {...rest}
      />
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
