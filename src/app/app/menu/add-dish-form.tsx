'use client'

import { useActionState, type ReactNode } from 'react'
import { addDish } from './actions'
import Link from 'next/link'
import { DishOptionsBuilder } from './dish-options-builder'
import { Field, Select, TextArea } from '@/components/field'
import { ChevronDownIcon, PlusIcon } from '@/components/icons'
import { FormMessage } from '@/components/form-message'
import { useImageSizeGuard } from '@/components/use-image-size-guard'
import { formKey, type FormState } from '@/lib/forms'
import { fromPayload } from '@/lib/menu/builder'

/** A collapsible section: closed unless it holds an error or something typed before a failed save. */
function Panel({ title, hint, open, children }: { title: string; hint: string; open: boolean; children: ReactNode }) {
  return (
    <details open={open || undefined} className="group rounded-lg border border-line bg-white">
      <summary className="flex min-h-11 cursor-pointer select-none list-none items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-mist/60 [&::-webkit-details-marker]:hidden">
        <span className="font-semibold">{title}</span>
        <span className="ml-auto hidden text-xs font-normal text-neutral-600 sm:inline">{hint}</span>
        <ChevronDownIcon className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180 max-sm:ml-auto" />
      </summary>
      <div className="space-y-3 border-t border-line bg-mist/40 p-3 sm:p-4">{children}</div>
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
      className="card"
    >
      <div className="border-b border-line px-4 py-4 sm:px-6">
        <h2 className="text-base font-semibold text-ink">Add dish</h2>
        <p className="mt-0.5 text-sm text-muted">Name and price are enough. Open a section below for more.</p>
      </div>
      <div className="space-y-4 p-4 sm:p-6">
      <Select
        label="Category"
        name="categoryId"
        defaultValue={v?.categoryId}
        options={categories.map((category) => ({ value: category.id, label: category.name_en }))}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name in English" name="nameEn" defaultValue={v?.nameEn ?? ''} required />
        <Field label="Name in Bangla (optional)" name="nameBn" lang="bn" defaultValue={v?.nameBn ?? ''} />
      </div>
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
        <p className="text-sm text-muted">A square photo looks best.</p>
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
      <button disabled={pending} className="btn-action">
        <PlusIcon />
        Add dish
      </button>
      </div>
    </form>
  )
}
