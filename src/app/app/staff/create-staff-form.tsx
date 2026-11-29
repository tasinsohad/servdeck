'use client'

import { useActionState, useId, useState } from 'react'
import { createStaffAccount, type CreateStaffState } from './actions'
import { Field } from '@/components/field'
import { useT } from '@/components/staff-text'
import { FormMessage } from '@/components/form-message'
import { CheckIcon, CopyIcon, PlusIcon } from '@/components/icons'
import { CreateTrigger, DialogBody, DialogFooter, FormDialog, useDialogTrigger } from '@/components/form-dialog'

/** The "Add staff member" button and the dialog it opens. */
export function AddStaffAction() {
  const t = useT()
  const dialog = useDialogTrigger()
  return (
    <>
      <CreateTrigger label={t.staffAdmin.addStaff} variant="primary" onOpen={dialog.show} icon={<PlusIcon />} />
      {dialog.open && (
        <FormDialog
          title={t.staffAdmin.addStaff}
          description={t.staffAdmin.addStaffHint}
          onClose={dialog.close}
          opener={dialog.opener}
        >
          <CreateStaffForm onClose={dialog.close} />
        </FormDialog>
      )}
    </>
  )
}

function CreateStaffForm({ onClose }: { onClose: () => void }) {
  const t = useT()
  const [state, formAction, pending] = useActionState<CreateStaffState, FormData>(createStaffAccount, {})
  if (state.tempPassword) return <CreatedAccount state={state} password={state.tempPassword} onClose={onClose} />
  return (
    <form action={formAction} className="flex min-h-0 flex-1 flex-col">
      <DialogBody>
        <Field label={t.staffAdmin.name} name="name" autoComplete="off" required />
        <Field label={t.staffAdmin.mobileNumber} name="phone" type="tel" inputMode="tel" placeholder="01712-345678" required />
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-neutral-700">{t.staffAdmin.role}</span>
          <select name="role" defaultValue="waiter" className="input">
            <option value="waiter">{t.staffAdmin.roleOptions.waiter}</option>
            <option value="kitchen">{t.staffAdmin.roleOptions.kitchen}</option>
            <option value="manager">{t.staffAdmin.roleOptions.manager}</option>
          </select>
        </label>
      </DialogBody>
      <DialogFooter message={<FormMessage state={state} />}>
        <button type="button" onClick={onClose} className="btn-secondary min-h-10">
          {t.common.cancel}
        </button>
        <button disabled={pending} className="btn-action justify-center">{t.staffAdmin.createAccount}</button>
      </DialogFooter>
    </form>
  )
}

/** The result: the temporary password is shown once, so make that clear and make it easy to copy. */
function CreatedAccount({ state, password, onClose }: { state: CreateStaffState; password: string; onClose: () => void }) {
  const t = useT()
  const [copied, setCopied] = useState(false)
  const inputId = useId()
  async function copy() {
    try {
      await navigator.clipboard.writeText(password)
      setCopied(true)
    } catch {
      // Clipboard blocked: the password is selectable in the field, so nothing is lost.
    }
  }
  return (
    <>
      <DialogBody>
        <FormMessage state={state} />
        <div>
          <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium text-neutral-700">
            {t.staffAdmin.temporaryPassword}
          </label>
          <div className="flex gap-2">
            <input
              id={inputId}
              readOnly
              value={password}
              onFocus={(event) => event.currentTarget.select()}
              className="min-w-0 flex-1 rounded-lg border border-line bg-mist px-3 py-2 font-mono"
            />
            <button type="button" onClick={copy} className="btn-secondary min-h-10 shrink-0">
              {copied ? <CheckIcon /> : <CopyIcon />}
              {copied ? t.staffAdmin.copied : t.staffAdmin.copy}
            </button>
          </div>
        </div>
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {t.staffAdmin.shownOnce}
        </p>
      </DialogBody>
      <DialogFooter>
        <button type="button" onClick={onClose} className="btn-action">
          {t.staffAdmin.done}
        </button>
      </DialogFooter>
    </>
  )
}
