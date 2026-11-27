'use client'

import { useActionState } from 'react'
import { TextArea } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'

export type AdminFormState = FormState & { tempPassword?: string }

const BUTTON = { action: 'btn-action', danger: 'btn-danger', primary: 'btn', secondary: 'btn-secondary' } as const

type Props = {
  /** The form's accessible name and its button's text. */
  label: string
  action: (prev: AdminFormState, form: FormData) => Promise<AdminFormState>
  tone?: keyof typeof BUTTON
  /** Asked with the browser's confirm dialog before anything is sent. */
  confirm?: string
  /** Asked only when a checkbox is changed to this state by this submit (e.g. locking ordering, closing sign-ups). */
  confirmChange?: { name: string; to: boolean; message: string }[]
  /** Most actions ask why (it goes into the audit log); notes do not. */
  reason?: boolean
  description?: string
  children?: React.ReactNode
}

/**
 * One admin action: optional extra fields, a reason, a result message and one button. After a failure the form
 * shows the typed reason again; the extra fields return to the values the page was rendered with.
 */
export function AdminActionForm({ label, action, tone = 'secondary', confirm, confirmChange, reason = true, description, children }: Props) {
  const [state, formAction, pending] = useActionState<AdminFormState, FormData>(action, {})
  return (
    <form
      key={formKey(state)}
      action={formAction}
      aria-label={label}
      className="space-y-3"
      onSubmit={(event) => {
        if (confirm && !window.confirm(confirm)) return event.preventDefault()
        for (const rule of confirmChange ?? []) {
          const box = event.currentTarget.elements.namedItem(rule.name)
          if (box instanceof HTMLInputElement && box.checked === rule.to && box.defaultChecked !== rule.to) {
            if (!window.confirm(rule.message)) return event.preventDefault()
          }
        }
      }}
    >
      {description && <p className="text-sm text-neutral-500">{description}</p>}
      {children}
      {reason && (
        <TextArea
          label="Reason"
          name="reason"
          rows={2}
          required
          minLength={3}
          maxLength={500}
          placeholder="Why? This goes into the audit log."
          defaultValue={state.values?.reason ?? ''}
        />
      )}
      <FormMessage state={state} />
      {state.tempPassword && (
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-neutral-700">Temporary password</span>
          <input readOnly value={state.tempPassword} className="input font-mono tracking-wider" />
        </label>
      )}
      <button disabled={pending} className={BUTTON[tone]}>{label}</button>
    </form>
  )
}
