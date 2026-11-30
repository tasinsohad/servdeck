'use client'

import Link from 'next/link'
import { useActionState, useEffect, useRef, useState } from 'react'
import { renameTable, setTableActive, regenerateQrCode } from './actions'
import { CardDownload } from './card-download'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { CreateTrigger, DialogBody, DialogFooter, FormDialog, focusFirstField, useDialogTrigger } from '@/components/form-dialog'
import { MenuDivider, OverflowMenu, menuItemClass, menuItemDangerClass } from '@/components/overflow-menu'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import { formKey, type FormState } from '@/lib/forms'

export type TableRowData = {
  id: string
  label: string
  qr_code: string
  active: boolean
  qr: { url: string; svg: string }
}

export function TableRow({ table }: { table: TableRowData }) {
  const t = useT()
  const edit = useDialogTrigger()
  const [toggleState, toggleAction, toggling] = useActionState<FormState, FormData>(
    setTableActive.bind(null, table.id, !table.active),
    {},
  )
  const [codeState, codeAction, regenerating] = useActionState<FormState, FormData>(
    regenerateQrCode.bind(null, table.id),
    {},
  )
  const [downloadState, setDownloadState] = useState<FormState>({})
  const toggleLabel = table.active ? t.tables.disable : t.tables.enable

  return (
    <tr className="align-top transition-colors hover:bg-mist/60 max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-2 max-sm:p-4">
      <td className="px-3 py-4 font-medium text-ink sm:px-5 max-sm:p-0">{table.label}</td>
      <td className="px-3 py-4 sm:px-5 max-sm:p-0">
        <span className={`chip ${table.active ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-600'}`}>
          {table.active ? t.tables.active : t.tables.disabled}
        </span>
      </td>
      <td className="px-3 py-4 sm:px-5 max-sm:col-span-2 max-sm:p-0">
        <div
          role="img"
          aria-label={t.tables.qrFor(table.label)}
          className={`w-24 rounded-md border border-line bg-white p-1 ${table.active ? '' : 'opacity-40'}`}
          dangerouslySetInnerHTML={{ __html: table.qr.svg }}
        />
        <Link
          href={`/t/${table.qr_code}`}
          target="_blank"
          aria-label={t.tables.openPage(table.label)}
          className="mt-1 inline-block text-sm font-medium text-brand-strong underline"
        >
          {t.tables.open}
        </Link>
        <p className="max-w-40 break-all font-mono text-[11px] text-neutral-600">{table.qr.url}</p>
      </td>
      <td className="px-3 py-4 sm:px-5 max-sm:col-span-2 max-sm:p-0">
        <div className="flex items-center justify-end gap-2">
          <CreateTrigger label={t.tables.edit} ariaLabel={t.tables.editAria(table.label)} variant="secondary" onOpen={edit.show} />
          <OverflowMenu label={t.tables.moreFor(table.label)}>
            <CardDownload tableId={table.id} label={table.label} onResult={setDownloadState} />
            <MenuDivider />
            <form action={toggleAction}>
              <button disabled={toggling} className={menuItemClass} aria-label={t.tables.toggleAria(toggleLabel, table.label)}>{toggleLabel}</button>
            </form>
            <MenuDivider />
            <form action={codeAction}>
              <ConfirmSubmit
                message={t.tables.confirmNewCode(table.label)}
                disabled={regenerating}
                className={menuItemDangerClass}
                aria-label={t.tables.newCodeAria(table.label)}
              >
                {t.tables.newCode}
              </ConfirmSubmit>
            </form>
          </OverflowMenu>
        </div>
        {edit.open && (
          <FormDialog title={t.tables.editTitle} onClose={edit.close} opener={edit.opener}>
            <EditTableForm table={table} onClose={edit.close} />
          </FormDialog>
        )}
        {/* Outside the forms: e2e reads the add-tables form's status with page.locator('form'). */}
        <div className="text-right">
          <FormMessage state={toggleState} />
          <FormMessage state={codeState} />
          <FormMessage state={downloadState} />
        </div>
      </td>
    </tr>
  )
}

function EditTableForm({ table, onClose }: { table: TableRowData; onClose: () => void }) {
  const t = useT()
  const [state, action, pending] = useActionState<FormState, FormData>(renameTable.bind(null, table.id), {})
  const formRef = useRef<HTMLFormElement>(null)
  const first = useRef(state)
  const failed = Boolean(state.error)
  // A rename gives no status text: on success the new label shows in the row, so close; on failure stay and refocus.
  useEffect(() => {
    if (state === first.current) return
    if (failed) focusFirstField(formRef.current)
    else onClose()
  }, [state, failed, onClose])
  return (
    <form ref={formRef} key={formKey(state, table.label)} action={action} aria-label={t.tables.editTitle} className="flex min-h-0 flex-1 flex-col">
      <DialogBody>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-neutral-700">{t.tables.labelField}</span>
          <input
            name="label"
            defaultValue={table.label}
            aria-label={t.tables.labelFor(table.label)}
            className="input"
          />
        </label>
      </DialogBody>
      <DialogFooter message={<FormMessage state={state} />}>
        <button type="button" onClick={onClose} className="btn-secondary min-h-10">{t.tables.cancel}</button>
        <button disabled={pending} className="btn-action">{t.tables.rename}</button>
      </DialogFooter>
    </form>
  )
}
