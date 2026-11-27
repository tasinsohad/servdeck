'use client'

import { useActionState } from 'react'
import { addCategory } from './actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'

export function AddCategoryForm() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(addCategory, {})
  const v = state.values
  return (
    <form key={formKey(state)} action={formAction} aria-label="Add category" className="card space-y-3 p-4 sm:p-6">
      <h2 className="text-base font-semibold">Add category</h2>
      <Field label="Name in English" name="nameEn" placeholder="Mains" defaultValue={v?.nameEn ?? ''} required />
      <Field label="Name in Bangla (optional)" name="nameBn" lang="bn" defaultValue={v?.nameBn ?? ''} />
      <FormMessage state={state} />
      <button disabled={pending} className="btn">Add category</button>
    </form>
  )
}
