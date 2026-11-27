'use client'

import { useActionState } from 'react'
import { addCategory } from './actions'
import { Field } from '@/components/field'
import { PlusIcon } from '@/components/icons'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'

export function AddCategoryForm() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(addCategory, {})
  const v = state.values
  return (
    <form key={formKey(state)} action={formAction} aria-label="Add category" className="card">
      <div className="border-b border-line px-4 py-4 sm:px-6">
        <h2 className="text-base font-semibold text-ink">Add category</h2>
        <p className="mt-0.5 text-sm text-muted">Group dishes the way customers look for them, like Starters or Mains.</p>
      </div>
      <div className="space-y-4 p-4 sm:p-6">
      <Field label="Name in English" name="nameEn" placeholder="Mains" defaultValue={v?.nameEn ?? ''} required />
      <Field label="Name in Bangla (optional)" name="nameBn" lang="bn" defaultValue={v?.nameBn ?? ''} />
      <FormMessage state={state} />
      <button disabled={pending} className="btn-action">
        <PlusIcon />
        Add category
      </button>
      </div>
    </form>
  )
}
