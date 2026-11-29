'use client'

import { useActionState, useEffect, useRef } from 'react'
import { addCategory } from './actions'
import { useT } from '@/components/staff-text'
import { Field } from '@/components/field'
import { PlusIcon } from '@/components/icons'
import { FormMessage } from '@/components/form-message'
import { CreateTrigger, DialogBody, DialogFooter, FormDialog, focusFirstField, useDialogTrigger } from '@/components/form-dialog'
import { formKey, type FormState } from '@/lib/forms'

/** The "Add new category" button and the dialog it opens. */
export function AddCategoryAction({ variant }: { variant: 'primary' | 'secondary' }) {
  const t = useT()
  const dialog = useDialogTrigger()
  return (
    <>
      <CreateTrigger
        label={t.menu.addNewCategory}
        variant={variant}
        onOpen={dialog.show}
        icon={variant === 'primary' ? <PlusIcon /> : undefined}
      />
      {dialog.open && (
        <FormDialog
          title={t.menu.addCategory}
          description={t.menu.addCategoryDescription}
          onClose={dialog.close}
          opener={dialog.opener}
        >
          <AddCategoryForm onClose={dialog.close} />
        </FormDialog>
      )}
    </>
  )
}

function AddCategoryForm({ onClose }: { onClose: () => void }) {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(addCategory, {})
  const formRef = useRef<HTMLFormElement>(null)
  const v = state.values
  // After a save, keep the dialog open and ready for the next category.
  useEffect(() => {
    if (state.message) focusFirstField(formRef.current)
  }, [state])
  return (
    <form
      ref={formRef}
      key={formKey(state)}
      action={formAction}
      aria-label={t.menu.addCategory}
      className="flex min-h-0 flex-1 flex-col"
    >
      <DialogBody>
        <Field label={t.menu.nameInEnglish} name="nameEn" placeholder={t.menu.categoryExample} defaultValue={v?.nameEn ?? ''} required />
        <Field label={t.menu.nameInBangla} name="nameBn" lang="bn" defaultValue={v?.nameBn ?? ''} />
      </DialogBody>
      <DialogFooter message={<FormMessage state={state} />}>
        <button type="button" onClick={onClose} className="btn-secondary min-h-10">
          {state.message ? t.menu.done : t.common.cancel}
        </button>
        <button disabled={pending} className="btn-action">
          <PlusIcon />
          {t.menu.addCategory}
        </button>
      </DialogFooter>
    </form>
  )
}
