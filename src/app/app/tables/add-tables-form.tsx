'use client'

import { useActionState } from 'react'
import { addTables } from './actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'

export function AddTablesForm() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(addTables, {})
  return (
    <form action={formAction} className="card flex flex-wrap items-end gap-3 p-4 sm:p-6">
      <Field
        label="Number of tables to add"
        name="count"
        type="number"
        inputMode="numeric"
        defaultValue={1}
        className="input w-28"
      />
      <button disabled={pending} className="btn">Add tables</button>
      <div className="basis-full">
        <FormMessage state={state} />
      </div>
    </form>
  )
}
