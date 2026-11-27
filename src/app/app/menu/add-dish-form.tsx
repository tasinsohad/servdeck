'use client'

import { useActionState, type ReactNode } from 'react'
import { addDish } from './actions'
import Link from 'next/link'
import { DishOptionsBuilder } from './dish-options-builder'
import { Field, Select, TextArea } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { useImageSizeGuard } from '@/components/use-image-size-guard'
import { formKey, type FormState } from '@/lib/forms'
import { fromPayload } from '@/lib/menu/builder'

/** A collapsible section: closed unless it holds an error or something typed before a failed save. */
function Panel({ title, hint, open, children }: { title: string; hint: string; open: boolean; children: ReactNode }) {
  return (
    <details open={open || undefined} className="rounded-lg border border-line">
      <summary className="flex cursor-pointer select-none flex-wrap items-baseline justify-between gap-x-3 px-3 py-2.5 text-sm font-medium text-neutral-800">
        <span>{title}</span>
        <span className="text-xs font-normal text-neutral-500">{hint}</span>
      </summary>
      <div className="space-y-3 border-t border-line p-3">{children}</div>
    </details>
  )
}

export function AddDishForm({ categories }: { categories: { id: string; name_en: string }[] }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(addDish, {})
  const guard = useImageSizeGuard()
  const v = state.values
  const error = guard.error ?? state.error
  const typed = (name: string) => Boolean(v?.[name])
  const textOpen = typed('descriptionEn') || typed('descriptionBn') || /description/i.test(error ?? '')
  const photoOpen = Boolean(guard.error) || /image|jpeg|photo/i.test(error ?? '')
  const optionsOpen = fromPayload(v?.groups).length > 0 || (error ?? '').startsWith('Option group')
  return (
    <form
      key={formKey(state, state.next?.href)}
      action={formAction}
      onSubmit={guard.onSubmit}
      aria-label="Add dish"
      className="card space-y-3 p-4 sm:p-6"
    >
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
      <Panel title="Description" hint="English and Bangla" open={textOpen}>
        <TextArea
          label="Description in English (optional)"
          name="descriptionEn"
          rows={2}
          maxLength={300}
          defaultValue={v?.descriptionEn ?? ''}
        />
        <TextArea
          label="Description in Bangla (optional)"
          name="descriptionBn"
          lang="bn"
          rows={2}
          maxLength={300}
          defaultValue={v?.descriptionBn ?? ''}
        />
      </Panel>
      <Panel title="Photo (optional)" hint="JPEG, PNG or WebP, up to 4 MB" open={photoOpen}>
        <Field
          label="Dish photo"
          name="photo"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="text-sm"
          {...guard.inputProps}
        />
        <p className="text-sm text-neutral-500">A square photo looks best.</p>
      </Panel>
      <Panel title="Sizes & extras" hint="Regular and Large, Extra egg" open={optionsOpen}>
        <DishOptionsBuilder initial={v?.groups} />
      </Panel>
      <FormMessage state={error ? { error } : state} />
      {state.next && (
        <Link href={state.next.href} className="btn-action w-full">
          {state.next.label}
        </Link>
      )}
      <button disabled={pending} className="btn">Add dish</button>
    </form>
  )
}
