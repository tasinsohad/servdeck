'use client'

import { useActionState, useEffect, useRef } from 'react'
import { addTables } from './actions'
import { PlusIcon } from '@/components/icons'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { CreateTrigger, DialogBody, DialogFooter, FormDialog, focusFirstField, useDialogTrigger } from '@/components/form-dialog'
import { useT } from '@/components/staff-text'
import type { FormState } from '@/lib/forms'

/** The "Add new tables" button and the dialog it opens. */
export function AddTablesAction({ variant = 'primary' }: { variant?: 'primary' | 'secondary' }) {
  const t = useT()
  const dialog = useDialogTrigger()
  return (
    <>
      <CreateTrigger
        label={t.tables.addNew}
        variant={variant}
        onOpen={dialog.show}
        icon={variant === 'primary' ? <PlusIcon /> : undefined}
      />
      {dialog.open && (
        <FormDialog
          title={t.tables.addTitle}
          description={t.tables.addDescription}
          onClose={dialog.close}
          opener={dialog.opener}
        >
          <AddTablesForm onClose={dialog.close} />
        </FormDialog>
      )}
    </>
  )
}

function AddTablesForm({ onClose }: { onClose: () => void }) {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(addTables, {})
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (state.message) focusFirstField(formRef.current)
  }, [state])
  return (
    <form ref={formRef} action={formAction} className="flex min-h-0 flex-1 flex-col">
      <DialogBody>
        <Field
          label={t.tables.countLabel}
          name="count"
          type="number"
          inputMode="numeric"
          defaultValue={1}
          className="input w-28"
        />
      </DialogBody>
      <DialogFooter message={<FormMessage state={state} />}>
        <button type="button" onClick={onClose} className="btn-secondary min-h-10">
          {state.message ? t.tables.done : t.tables.cancel}
        </button>
        <button disabled={pending} className="btn-action">
          <PlusIcon />
          {t.tables.addSubmit}
        </button>
      </DialogFooter>
    </form>
  )
}
