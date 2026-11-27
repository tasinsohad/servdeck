'use client'

import { useActionState } from 'react'
import { addTables } from './actions'
import { PlusIcon } from '@/components/icons'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'

export function AddTablesForm() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(addTables, {})
  return (
    <form action={formAction} className="card flex flex-wrap items-end gap-x-4 gap-y-2 p-4 sm:p-6">
      <div className="basis-full">
        <h2 className="text-base font-semibold text-ink">Add tables</h2>
        <p className="text-sm text-muted">New tables are numbered after your existing ones. Each gets a QR code to print.</p>
      </div>
      <Field
        label="Number of tables to add"
        name="count"
        type="number"
        inputMode="numeric"
        defaultValue={1}
        className="input w-28"
      />
      <button disabled={pending} className="btn-action">
        <PlusIcon />
        Add tables
      </button>
      <div className="basis-full">
        <FormMessage state={state} />
      </div>
    </form>
  )
}
