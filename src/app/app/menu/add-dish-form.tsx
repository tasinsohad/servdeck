'use client'

import { useActionState, useEffect, useRef, type ReactNode } from 'react'
import { addDish } from './actions'
import Link from 'next/link'
import { DishOptionsBuilder } from './dish-options-builder'
import { Field, Select, TextArea } from '@/components/field'
import { CameraIcon, ChevronDownIcon, PlusIcon } from '@/components/icons'
import { FormMessage } from '@/components/form-message'
import { useMessage } from '@/components/staff-text'
import { CreateTrigger, DialogBody, DialogFooter, FormDialog, focusFirstField, useDialogTrigger } from '@/components/form-dialog'
import { PhotoPicker } from '@/components/photo-picker'
import { useImageSizeGuard } from '@/components/use-image-size-guard'
import { DISH_PHOTO } from '@/lib/images'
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

type Category = { id: string; name_en: string }

/** The "Add menu item" button and the slide-over panel it opens. Disabled until a category exists. */
export function AddDishAction({ categories, describedBy }: { categories: Category[]; describedBy?: string }) {
  const dialog = useDialogTrigger()
  return (
    <>
      <CreateTrigger
        label="Add menu item"
        variant="primary"
        onOpen={dialog.show}
        disabled={categories.length === 0}
        describedBy={describedBy}
        icon={<PlusIcon />}
      />
      {dialog.open && (
        <FormDialog
          title="Add dish"
          description="Name and price are enough. Open a section below for more."
          variant="panel"
          onClose={dialog.close}
          opener={dialog.opener}
        >
          <AddDishForm categories={categories} onClose={dialog.close} />
        </FormDialog>
      )}
    </>
  )
}

function AddDishForm({ categories, onClose }: { categories: Category[]; onClose: () => void }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(addDish, {})
  const guard = useImageSizeGuard()
  const translate = useMessage()
  const formRef = useRef<HTMLFormElement>(null)
  const v = state.values
  const error = guard.error ?? state.error
  const typed = (name: string) => Boolean(v?.[name])
  const textOpen = typed('descriptionEn') || typed('descriptionBn') || /description/i.test(error ?? '')
  const photoOpen = Boolean(guard.error) || /image|jpeg|photo/i.test(error ?? '')
  const optionsOpen = fromPayload(v?.groups).length > 0 || (error ?? '').startsWith('Option group')
  // After a save, keep the panel open and ready for the next dish.
  useEffect(() => {
    if (state.message) focusFirstField(formRef.current)
  }, [state])
  return (
    <form
      ref={formRef}
      key={formKey(state, state.next?.href)}
      action={formAction}
      onSubmit={guard.onSubmit}
      aria-label="Add dish"
      className="flex min-h-0 flex-1 flex-col"
    >
      <DialogBody>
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
        <Panel title="Photo (optional)" hint="JPEG, PNG or WebP" open={photoOpen}>
          <PhotoPicker label="Dish photo" name="photo" shrink={DISH_PHOTO} onReady={guard.check} />
          <p className="text-sm text-muted">A square photo looks best.</p>
        </Panel>
        <Panel title="Sizes & extras" hint="Regular and Large, Extra egg" open={optionsOpen}>
          <DishOptionsBuilder initial={v?.groups} />
        </Panel>
        <p className="flex items-start gap-2 rounded-lg bg-paper px-3 py-2.5 text-sm text-neutral-700">
          <CameraIcon className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
          <span>
            Have a printed menu?{' '}
            <Link href="/app/menu/import" className="font-medium text-brand-strong underline underline-offset-2">
              Import it from a photo
            </Link>{' '}
            and add every dish at once.
          </span>
        </p>
      </DialogBody>
      <DialogFooter
        message={
          <>
            <FormMessage state={error ? { error } : state} />
            {state.next && !error && (
              <Link href={state.next.href} className="mt-1 inline-block text-sm font-medium text-brand-strong underline">
                {translate(state.next.label)}
              </Link>
            )}
          </>
        }
      >
        <button type="button" onClick={onClose} className="btn-secondary min-h-10">
          {state.message && !error ? 'Done' : 'Cancel'}
        </button>
        <button disabled={pending} className="btn-action">
          <PlusIcon />
          Add dish
        </button>
      </DialogFooter>
    </form>
  )
}
