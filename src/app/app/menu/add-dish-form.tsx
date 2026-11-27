'use client'

import { useActionState } from 'react'
import { addDish } from './actions'
import { Field, Select } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'

export function AddDishForm({ categories }: { categories: { id: string; name_en: string }[] }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(addDish, {})
  const v = state.values
  return (
    <form key={formKey(state)} action={formAction} aria-label="Add dish" className="card space-y-3 p-4 sm:p-6">
      <h2 className="text-base font-semibold">Add dish</h2>
      <Select
        label="Category"
        name="categoryId"
        defaultValue={v?.categoryId}
        options={categories.map((category) => ({ value: category.id, label: category.name_en }))}
      />
      <Field label="Name in English" name="nameEn" defaultValue={v?.nameEn ?? ''} required />
      <Field label="Name in Bangla (optional)" name="nameBn" lang="bn" defaultValue={v?.nameBn ?? ''} />
      <Field label="Price (৳)" name="price" inputMode="decimal" placeholder="250" defaultValue={v?.price ?? ''} required />
      <p className="text-sm text-neutral-500">Add a description, photo and options after creating the dish.</p>
      <FormMessage state={state} />
      <button disabled={pending} className="btn">Add dish</button>
    </form>
  )
}
