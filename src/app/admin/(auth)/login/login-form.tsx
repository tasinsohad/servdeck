'use client'

import { useActionState } from 'react'
import { adminLogIn } from './actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'

export function AdminLoginForm() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(adminLogIn, {})
  return (
    <form action={formAction} aria-label="Admin login" className="space-y-4">
      <Field label="Email" name="email" type="email" autoComplete="username" required />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required />
      <FormMessage state={state} />
      <button disabled={pending} className="btn w-full">Log in</button>
    </form>
  )
}
