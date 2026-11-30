'use client'

import Link from 'next/link'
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
      <p className="text-center text-xs text-neutral-600">
        {t.auth.activityNotice}{' '}
        <Link href="/terms" className="font-medium text-brand underline-offset-4 hover:underline">
          {t.auth.termsLink}
        </Link>
      </p>
    </form>
  )
}
