'use client'

import { useActionState } from 'react'
import { createStaffAccount, type CreateStaffState } from './actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'

export function CreateStaffForm() {
  const [state, formAction, pending] = useActionState<CreateStaffState, FormData>(createStaffAccount, {})
  return (
    <div className="card space-y-3 p-4 sm:p-6">
      <form action={formAction} className="grid gap-3 sm:grid-cols-4 sm:items-end">
        <Field label="Name" name="name" autoComplete="off" required />
        <Field label="Mobile number" name="phone" type="tel" inputMode="tel" placeholder="01712-345678" required />
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-neutral-700">Role</span>
          <select name="role" defaultValue="waiter" className="input">
            <option value="waiter">Waiter</option>
            <option value="kitchen">Kitchen</option>
            <option value="manager">Manager</option>
          </select>
        </label>
        <button disabled={pending} className="btn justify-center">Create account</button>
      </form>
      <FormMessage state={state} />
      {state.tempPassword && (
        <label className="block max-w-xs">
          <span className="mb-1.5 block text-sm font-medium text-neutral-700">Temporary password</span>
          <input
            readOnly
            value={state.tempPassword}
            onFocus={(event) => event.currentTarget.select()}
            className="w-full rounded-lg border border-line bg-mist px-3 py-2 font-mono"
          />
        </label>
      )}
    </div>
  )
}
