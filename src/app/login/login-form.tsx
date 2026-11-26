'use client'

import { useActionState } from 'react'
import { logIn } from './actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'

export function LoginForm() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(logIn, {})
  return (
    <form action={formAction} className="space-y-4">
      <Field label="Email or mobile number" name="identifier" autoComplete="username" required />
      <Field label="Password" name="password" type="password" autoComplete="current-password" required />
      <FormMessage state={state} />
      <button disabled={pending} className="btn w-full justify-center">Log in</button>
    </form>
  )
}
