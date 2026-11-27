'use client'

import { useActionState } from 'react'
import { updateDish } from './actions'
import { Field, Select, TextArea } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'
import { takaAmount } from '@/lib/money'

export type DishFormData = {
  id: string
  category_id: string
  name_en: string
  name_bn: string
  description_en: string
  description_bn: string
  price: number
}

export function DishForm({ dish, categories }: { dish: DishFormData; categories: { id: string; name_en: string }[] }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(updateDish.bind(null, dish.id), {})
  const v = state.values
  // Only the editable fields feed the key, so a photo change doesn't remount the form and drop unsaved edits.
  const initial = {
    category_id: dish.category_id,
    name_en: dish.name_en,
    name_bn: dish.name_bn,
    description_en: dish.description_en,
    description_bn: dish.description_bn,
    price: dish.price,
  }
  return (
    <form key={formKey(state, initial)} action={formAction} aria-label="Dish details" className="space-y-4">
      <Select
        label="Category"
        name="categoryId"
        defaultValue={v?.categoryId ?? dish.category_id}
        options={categories.map((category) => ({ value: category.id, label: category.name_en }))}
      />
      <Field label="Name in English" name="nameEn" defaultValue={v?.nameEn ?? dish.name_en} required />
      <Field label="Name in Bangla (optional)" name="nameBn" lang="bn" defaultValue={v?.nameBn ?? dish.name_bn} />
      <TextArea
        label="Description in English (optional)"
        name="descriptionEn"
        maxLength={300}
        defaultValue={v?.descriptionEn ?? dish.description_en}
      />
      <TextArea
        label="Description in Bangla (optional)"
        name="descriptionBn"
        lang="bn"
        maxLength={300}
        defaultValue={v?.descriptionBn ?? dish.description_bn}
      />
      <Field
        label="Price (৳)"
        name="price"
        inputMode="decimal"
        defaultValue={v?.price ?? takaAmount(dish.price)}
        required
      />
      <FormMessage state={state} />
      <button disabled={pending} className="btn-action">Save dish</button>
    </form>
  )
}
