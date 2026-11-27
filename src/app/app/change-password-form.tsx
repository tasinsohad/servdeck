'use client'

import { useActionState } from 'react'
import { changeOwnPassword } from './actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'

export function ChangePasswordForm() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(changeOwnPassword, {})
  return (
    <form action={formAction} className="space-y-4">
      <Field label="New password" name="password" type="password" autoComplete="new-password" required />
      <Field label="Confirm new password" name="confirm" type="password" autoComplete="new-password" required />
      <FormMessage state={state} />
      <button disabled={pending} className="btn-action w-full justify-center">Save password</button>
    </form>
  )
}
