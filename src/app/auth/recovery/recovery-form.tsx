'use client'

import { useActionState, useEffect, useState } from 'react'
import Link from 'next/link'
import { createBrowserClient } from '@supabase/ssr'
import type { Database } from '@/lib/supabase/database.types'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import { parseRecoveryHash, type RecoveryTarget } from '@/lib/auth/recovery'
import { setNewPassword, type RecoveryState } from './actions'

type Status = 'checking' | 'ready' | 'invalid'

/** A client of its own that does not read the URL itself (the shared browser client expects PKCE codes). */
function recoveryClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { isSingleton: false, auth: { detectSessionInUrl: false } },
  )
}

export function RecoveryForm({ next }: { next: RecoveryTarget }) {
  const t = useT()
  const [status, setStatus] = useState<Status>('checking')
  const [state, formAction, pending] = useActionState<RecoveryState, FormData>(setNewPassword.bind(null, next), {})

  useEffect(() => {
    const tokens = parseRecoveryHash(window.location.hash)
    const supabase = recoveryClient()
    let cancelled = false
    async function start() {
      if (tokens) {
        // Take the tokens out of the address bar first, then store the link's session in the cookies the server reads.
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
        const { error } = await supabase.auth.setSession(tokens)
        if (!cancelled) setStatus(error ? 'invalid' : 'ready')
        return
      }
      const { data } = await supabase.auth.getUser()
      if (!cancelled) setStatus(data.user ? 'ready' : 'invalid')
    }
    void start()
    return () => {
      cancelled = true
    }
  }, [])

  if (status === 'checking') return <p role="status" className="text-sm text-neutral-600">{t.auth.checkingLink}</p>
  if (status === 'invalid') {
    return (
      <div className="space-y-3">
        <p role="alert" className="text-sm text-red-700">
          {t.auth.linkExpired}
        </p>
        <Link
          href={next === '/admin' ? '/admin/login' : '/login'}
          className="inline-block text-sm font-medium text-brand underline-offset-4 hover:underline"
        >
          {t.auth.backToLogIn}
        </Link>
      </div>
    )
  }
  return (
    <form action={formAction} aria-label={t.auth.newPasswordForm} className="space-y-4">
      <Field label={t.auth.newPassword} name="password" type="password" autoComplete="new-password" required />
      <Field label={t.auth.confirmPassword} name="confirm" type="password" autoComplete="new-password" required />
      {state.needsCode && (
        <Field
          label={t.auth.sixDigitCode}
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
        />
      )}
      <FormMessage state={state} />
      <button disabled={pending} className="btn w-full">{t.auth.savePassword}</button>
    </form>
  )
}
