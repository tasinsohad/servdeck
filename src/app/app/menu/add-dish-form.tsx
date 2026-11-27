'use client'

import { useActionState } from 'react'
import { addDish } from './actions'
import Link from 'next/link'
import { Field, Select, TextArea } from '@/components/field'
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
      <TextArea
        label="Description in English (optional)"
        name="descriptionEn"
        rows={2}
        defaultValue={v?.descriptionEn ?? ''}
      />
      <p className="text-sm text-neutral-500">
        Sizes, extras, a Bangla description and a photo are added on the dish&apos;s page after you create it.
      </p>
      <FormMessage state={state} />
      {state.next && (
        <Link href={state.next.href} className="btn-action w-full">
          {state.next.label}
        </Link>
      )}
      <button disabled={pending} className="btn">Add dish</button>
    </form>
  )
}
