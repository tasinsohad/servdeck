'use client'

import { useActionState } from 'react'
import { verifyAdminCode } from '../actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'

export function VerifyForm() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(verifyAdminCode, {})
  return (
    <form action={formAction} aria-label="Authenticator code" className="space-y-4">
      <Field
        label="6-digit code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
      />
      <FormMessage state={state} />
      <button disabled={pending} className="btn w-full">Verify</button>
    </form>
  )
}
