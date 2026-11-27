'use client'

import { useActionState, type ReactNode } from 'react'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'

type Props = {
  action: (state: FormState, form: FormData) => Promise<FormState>
  label: string
  className?: string
  formClassName?: string
  icon?: ReactNode
  disabled?: boolean
  onSubmit?: () => void
}

/** One-button form for an order transition; shows why it failed instead of failing silently. */
export function OrderActionButton({
  action,
  label,
  className = 'btn',
  formClassName = '',
  icon,
  disabled = false,
  onSubmit,
}: Props) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(async (prev, form) => {
    onSubmit?.()
    return action(prev, form)
  }, {})
  return (
    <form action={formAction} className={`space-y-1 ${formClassName}`}>
      <button disabled={disabled || pending} className={className}>
        {icon}
        {label}
      </button>
      <FormMessage state={state} />
    </form>
  )
}
