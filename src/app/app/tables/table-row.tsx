'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { renameTable, setTableActive, regenerateQrCode } from './actions'
import { ConfirmSubmit } from '@/components/confirm-submit'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'

export type TableRowData = {
  id: string
  label: string
  qr_code: string
  active: boolean
  qr: { url: string; svg: string }
}

export function TableRow({ table }: { table: TableRowData }) {
  const [state, renameAction, pending] = useActionState<FormState, FormData>(
    renameTable.bind(null, table.id),
    {},
  )
  const [toggleState, toggleAction, toggling] = useActionState<FormState, FormData>(
    setTableActive.bind(null, table.id, !table.active),
    {},
  )
  const [codeState, codeAction, regenerating] = useActionState<FormState, FormData>(
    regenerateQrCode.bind(null, table.id),
    {},
  )
  const toggleLabel = table.active ? 'Disable' : 'Enable'

  return (
    <tr className="align-top">
      <td className="px-4 py-3">
        <form action={renameAction} className="flex gap-2">
          <input
            name="label"
            defaultValue={table.label}
            aria-label={`Label for ${table.label}`}
            className="input w-32 !py-1.5"
          />
          <button disabled={pending} className="btn-secondary">Rename</button>
        </form>
        <FormMessage state={state} />
      </td>
      <td className="px-4 py-3">
        <span className={`chip ${table.active ? 'bg-brand-tint text-brand-strong' : 'bg-mist text-neutral-500'}`}>
          {table.active ? 'Active' : 'Disabled'}
        </span>
      </td>
      <td className="px-4 py-3">
        <div
          role="img"
          aria-label={`QR code for ${table.label}`}
          className={`w-24 rounded-md border border-line bg-white p-1 ${table.active ? '' : 'opacity-40'}`}
          dangerouslySetInnerHTML={{ __html: table.qr.svg }}
        />
        <Link
          href={`/t/${table.qr_code}`}
          target="_blank"
          aria-label={`Open ${table.label} customer page`}
          className="mt-1 inline-block text-sm font-medium text-brand-strong underline"
        >
          Open
        </Link>
        <p className="max-w-40 break-all text-xs text-neutral-500">{table.qr.url}</p>
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap gap-2">
        <form action={toggleAction}>
          <button disabled={toggling} className="btn-secondary" aria-label={`${toggleLabel} ${table.label}`}>{toggleLabel}</button>
        </form>
        <form action={codeAction}>
          <ConfirmSubmit
            message={`Make a new QR code for ${table.label}? The old printed code will stop working.`}
            disabled={regenerating}
            className="btn-secondary"
            aria-label={`New code for ${table.label}`}
          >
            New code
          </ConfirmSubmit>
        </form>
        </div>
        {/* Outside the forms: e2e reads the add-tables form's status with page.locator('form'). */}
        <FormMessage state={toggleState} />
        <FormMessage state={codeState} />
      </td>
    </tr>
  )
}
