'use client'

import { useActionState, useId, useState } from 'react'
import { createStaffAccount, type CreateStaffState } from './actions'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { CheckIcon, CopyIcon, PlusIcon } from '@/components/icons'
import { CreateTrigger, DialogBody, DialogFooter, FormDialog, useDialogTrigger } from '@/components/form-dialog'

/** The "Add staff member" button and the dialog it opens. */
export function AddStaffAction() {
  const dialog = useDialogTrigger()
  return (
    <>
      <CreateTrigger label="Add staff member" variant="primary" onOpen={dialog.show} icon={<PlusIcon />} />
      {dialog.open && (
        <FormDialog
          title="Add staff member"
          description="We make a temporary password for you to hand over."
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
  const [state, formAction, pending] = useActionState<CreateStaffState, FormData>(createStaffAccount, {})
  if (state.tempPassword) return <CreatedAccount state={state} password={state.tempPassword} onClose={onClose} />
  return (
    <form action={formAction} className="flex min-h-0 flex-1 flex-col">
      <DialogBody>
        <Field label="Name" name="name" autoComplete="off" required />
        <Field label="Mobile number" name="phone" type="tel" inputMode="tel" placeholder="01712-345678" required />
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-neutral-700">Role</span>
          <select name="role" defaultValue="waiter" className="input">
            <option value="waiter">Waiter</option>
            <option value="kitchen">Kitchen</option>
            <option value="manager">Manager</option>
          </select>
        </label>
      </DialogBody>
      <DialogFooter message={<FormMessage state={state} />}>
        <button type="button" onClick={onClose} className="btn-secondary min-h-10">
          Cancel
        </button>
        <button disabled={pending} className="btn-action justify-center">Create account</button>
      </DialogFooter>
    </form>
  )
}

/** The result: the temporary password is shown once, so make that clear and make it easy to copy. */
function CreatedAccount({ state, password, onClose }: { state: CreateStaffState; password: string; onClose: () => void }) {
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
            Temporary password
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
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        </div>
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          This password is shown only once. Copy it now and hand it over. If it is lost, reset it from the Staff list.
        </p>
      </DialogBody>
      <DialogFooter>
        <button type="button" onClick={onClose} className="btn-action">
          Done
        </button>
      </DialogFooter>
    </>
  )
}
