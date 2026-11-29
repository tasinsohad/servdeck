'use client'

import { useActionState } from 'react'
import { logIn } from './actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import type { FormState } from '@/lib/forms'

export function LoginForm() {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(logIn, {})
  return (
    <form action={formAction} className="space-y-4">
      <Field label={t.auth.emailOrMobile} name="identifier" autoComplete="username" required />
      <Field label={t.auth.password} name="password" type="password" autoComplete="current-password" required />
      <FormMessage state={state} />
      <button disabled={pending} className="btn w-full">{t.auth.logIn}</button>
    </form>
  )
}
