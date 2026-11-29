'use client'

import { useActionState } from 'react'
import { changeOwnPassword } from './actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import type { FormState } from '@/lib/forms'

export function ChangePasswordForm() {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(changeOwnPassword, {})
  return (
    <form action={formAction} className="space-y-4">
      <Field label={t.auth.newPassword} name="password" type="password" autoComplete="new-password" required />
      <Field label={t.auth.confirmPassword} name="confirm" type="password" autoComplete="new-password" required />
      <FormMessage state={state} />
      <button disabled={pending} className="btn-action w-full justify-center">{t.auth.savePassword}</button>
    </form>
  )
}
