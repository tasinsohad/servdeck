'use client'

import { useActionState } from 'react'
import { finishEnrolment, startEnrolment, type EnrolState, type FinishState } from './actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { qrImageSrc } from '@/lib/auth/totp'

export function EnrollForm() {
  const [setup, startAction, starting] = useActionState<EnrolState, FormData>(startEnrolment, {})
  const [result, finishAction, finishing] = useActionState<FinishState, FormData>(finishEnrolment, {})

  // The setup expired or was removed: back to the first step (a new setup has a new factor id).
  const expired = result.restart === true && result.factorId === setup.factorId
  if (!setup.factorId || !setup.qrCode || !setup.secret || expired) {
    return (
      <form action={startAction} aria-label="Set up authenticator" className="space-y-4">
        <p className="text-sm text-neutral-600">You do this once. Have the authenticator app on your phone ready.</p>
        <FormMessage state={expired ? result : setup} />
        <button disabled={starting} className="btn w-full">Set up authenticator</button>
      </form>
    )
  }

  return (
    <form action={finishAction} aria-label="Confirm authenticator" className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-neutral-600">
        <li>In your authenticator app, add an account and scan this code.</li>
        <li>Type the 6-digit code the app shows.</li>
      </ol>
      {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL from Supabase, nothing to optimise */}
      <img
        src={qrImageSrc(setup.qrCode)}
        alt="QR code for your authenticator app"
        width={176}
        height={176}
        className="mx-auto rounded-lg border border-line bg-white p-2"
      />
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-neutral-700">Setup key</span>
        <input readOnly value={setup.secret} aria-describedby="setup-key-hint" className="input font-mono text-xs tracking-wider" />
        <span id="setup-key-hint" className="mt-1 block text-xs text-neutral-500">
          Can&apos;t scan? Type this key into the app instead.
        </span>
      </label>
      <input type="hidden" name="factorId" value={setup.factorId} />
      <Field
        label="6-digit code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required
      />
      <FormMessage state={result.factorId === setup.factorId && result.restart ? {} : result} />
      <button disabled={finishing} className="btn-action w-full">Turn on two-step login</button>
    </form>
  )
}
