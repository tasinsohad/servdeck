'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { signUp } from './actions'
import { AuthShell } from '@/components/auth-shell'
import { AuthLanguageSwitch } from '@/components/auth-language-switch'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import type { Lang } from '@/lib/i18n'
import type { FormState } from '@/lib/forms'

export function SignUpForm({ lang }: { lang: Lang }) {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(signUp, {})
  return (
    <AuthShell
      title={t.auth.signUpTitle}
      subtitle={t.auth.signUpSubtitle}
      footer={
        <>
          {t.auth.haveAccount}{' '}
          <Link href="/login" className="font-medium text-brand underline-offset-4 hover:underline">
            {t.auth.logIn}
          </Link>
        </>
      }
    >
      <AuthLanguageSwitch lang={lang} />
      <form action={formAction} className="space-y-4">
        <Field label={t.auth.restaurantName} name="restaurantName" required />
        <Field label={t.auth.yourName} name="managerName" autoComplete="name" required />
        <Field label={t.auth.email} name="email" type="email" autoComplete="email" required />
        <Field label={t.auth.password} name="password" type="password" autoComplete="new-password" required />
        <FormMessage state={state} />
        <button disabled={pending} className="btn w-full">{t.auth.createRestaurant}</button>
        <p className="text-center text-xs text-neutral-600">
          {t.auth.activityNotice}{' '}
          <Link href="/terms" className="font-medium text-brand underline-offset-4 hover:underline">
            {t.auth.termsLink}
          </Link>
        </p>
      </form>
    </AuthShell>
  )
}
