'use client'

import { useActionState } from 'react'
import { createStaffAccount, type CreateStaffState } from './actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'

export function CreateStaffForm() {
  const [state, formAction, pending] = useActionState<CreateStaffState, FormData>(createStaffAccount, {})
  return (
    <div className="space-y-3">
      <form action={formAction} className="grid gap-3 sm:grid-cols-4 sm:items-end">
        <Field label="Name" name="name" autoComplete="off" required />
        <Field label="Mobile number" name="phone" type="tel" inputMode="tel" placeholder="01712-345678" required />
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Role</span>
          <select name="role" defaultValue="waiter" className="w-full rounded-md border border-neutral-300 px-3 py-2">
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
          <span className="mb-1 block text-sm font-medium">Temporary password</span>
          <input
            readOnly
            value={state.tempPassword}
            onFocus={(event) => event.currentTarget.select()}
            className="w-full rounded-md border border-neutral-300 bg-neutral-50 px-3 py-2 font-mono"
          />
        </label>
      )}
    </div>
  )
}
