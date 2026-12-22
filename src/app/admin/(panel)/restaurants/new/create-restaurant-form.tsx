'use client'

import Link from 'next/link'
import { useActionState, useState } from 'react'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { formKey } from '@/lib/forms'
import { createRestaurant, type CreateRestaurantState } from '../account-actions'
import { OpenAccountButton } from '../open-account-button'

export function CreateRestaurantForm() {
  const [state, action, pending] = useActionState<CreateRestaurantState, FormData>(createRestaurant, {})
  if (state.created) return <CreatedRestaurant created={state.created} />
  return (
    <form key={formKey(state)} action={action} aria-label="Create restaurant" className="card space-y-4 p-4 shadow-sm sm:p-6">
      <Field label="Restaurant name" name="restaurantName" maxLength={120} defaultValue={state.values?.restaurantName} required />
      <Field label="Owner name" name="ownerName" maxLength={80} autoComplete="off" defaultValue={state.values?.ownerName} required />
      <Field
        label="Owner email"
        name="ownerEmail"
        type="email"
        autoComplete="off"
        defaultValue={state.values?.ownerEmail}
        required
      />
      <p className="text-sm text-muted">
        The owner logs in with this email. Nothing is emailed to them: you get a temporary password to pass on, and they
        choose their own the first time they log in.
      </p>
      <FormMessage state={state} />
      <button disabled={pending} className="btn">{pending ? 'Creating…' : 'Create restaurant'}</button>
    </form>
  )
}

function CreatedRestaurant({ created }: { created: NonNullable<CreateRestaurantState['created']> }) {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null)
  const details = `${created.name} is ready on Servdeck.\nLog in: ${created.loginUrl}\nEmail: ${created.email}\nTemporary password: ${created.tempPassword}\nYou will choose your own password when you first log in.`
  async function copy() {
    try {
      await navigator.clipboard.writeText(details)
      setCopied('yes')
    } catch {
      setCopied('failed')
    }
  }
  return (
    <section aria-label="Login details" className="card space-y-4 p-4 shadow-sm sm:p-6">
      <div>
        <h2 className="text-base font-semibold text-ink">{created.name} is ready</h2>
        <p className="mt-0.5 text-sm text-muted">
          Send these login details to the owner. The password is shown only now, so copy it before you leave this page.
        </p>
      </div>
      <textarea readOnly rows={6} value={details} aria-label="Login details to send" className="input font-mono text-sm" />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={copy} className="btn">Copy login details</button>
        <span role="status" className="text-sm font-medium text-brand-strong">
          {copied === 'yes' && 'Copied.'}
          {copied === 'failed' && 'Could not copy. Select the text above instead.'}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <OpenAccountButton restaurantId={created.id} restaurantName={created.name} />
        <Link href={`/admin/restaurants/${created.id}/subscription`} className="btn-secondary">Set its plan</Link>
        <Link href={`/admin/restaurants/${created.id}`} className="btn-secondary">Restaurant details</Link>
      </div>
    </section>
  )
}
