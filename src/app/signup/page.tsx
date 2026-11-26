'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { signUp } from './actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'

export default function SignUpPage() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(signUp, {})
  return (
    <main className="mx-auto max-w-sm p-6">
      <h1 className="mb-6 text-2xl font-semibold">Create your restaurant</h1>
      <form action={formAction} className="space-y-4">
        <Field label="Restaurant name" name="restaurantName" required />
        <Field label="Your name" name="managerName" autoComplete="name" required />
        <Field label="Email" name="email" type="email" autoComplete="email" required />
        <Field label="Password" name="password" type="password" autoComplete="new-password" required />
        <FormMessage state={state} />
        <button disabled={pending} className="btn w-full justify-center">Create restaurant</button>
      </form>
      <p className="mt-4 text-sm">
        Already have an account? <Link href="/login" className="underline">Log in</Link>
      </p>
    </main>
  )
}
