'use client'

import { useActionState, useEffect, useRef } from 'react'
import { addCategory } from './actions'
import { Field } from '@/components/field'
import { PlusIcon } from '@/components/icons'
import { FormMessage } from '@/components/form-message'
import { CreateTrigger, DialogBody, DialogFooter, FormDialog, focusFirstField, useDialogTrigger } from '@/components/form-dialog'
import { formKey, type FormState } from '@/lib/forms'

/** The "Add new category" button and the dialog it opens. */
export function AddCategoryAction({ variant }: { variant: 'primary' | 'secondary' }) {
  const dialog = useDialogTrigger()
  return (
    <>
      <CreateTrigger
        label="Add new category"
        variant={variant}
        onOpen={dialog.show}
        icon={variant === 'primary' ? <PlusIcon /> : undefined}
      />
      {dialog.open && (
        <FormDialog
          title="Add category"
          description="Group dishes the way customers look for them, like Starters or Mains."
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
      aria-label="Add category"
      className="flex min-h-0 flex-1 flex-col"
    >
      <DialogBody>
        <Field label="Name in English" name="nameEn" placeholder="Mains" defaultValue={v?.nameEn ?? ''} required />
        <Field label="Name in Bangla (optional)" name="nameBn" lang="bn" defaultValue={v?.nameBn ?? ''} />
      </DialogBody>
      <DialogFooter message={<FormMessage state={state} />}>
        <button type="button" onClick={onClose} className="btn-secondary min-h-10">
          {state.message ? 'Done' : 'Cancel'}
        </button>
        <button disabled={pending} className="btn-action">
          <PlusIcon />
          Add category
        </button>
      </DialogFooter>
    </form>
  )
}
