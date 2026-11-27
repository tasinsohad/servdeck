'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { signUp } from './actions'
import { AuthShell } from '@/components/auth-shell'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'

export default function SignUpPage() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(signUp, {})
  return (
    <AuthShell
      title="Create your restaurant"
      subtitle="Set up tables, your menu and staff accounts in minutes."
      footer={
        <>
          Already have an account?{' '}
          <Link href="/login" className="font-medium text-brand underline-offset-4 hover:underline">
            Log in
          </Link>
        </>
      }
    >
      <form action={formAction} className="space-y-4">
        <Field label="Restaurant name" name="restaurantName" required />
        <Field label="Your name" name="managerName" autoComplete="name" required />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" autoComplete="new-password" required />
        <FormMessage state={state} />
        <button disabled={pending} className="btn w-full">Create restaurant</button>
      </form>
    </AuthShell>
  )
}
