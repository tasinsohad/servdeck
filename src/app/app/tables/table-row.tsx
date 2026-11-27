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
  const toggleLabel = table.active ? 'Disable' : 'Enable'

  return (
    <tr className="border-b align-top">
      <td className="py-2 pr-4">
        <form action={renameAction} className="flex gap-2">
          <input
            name="label"
            defaultValue={table.label}
            aria-label={`Label for ${table.label}`}
            className="w-32 rounded-md border border-neutral-300 px-2 py-1"
          />
          <button disabled={pending} className="btn-secondary">Rename</button>
        </form>
        <FormMessage state={state} />
      </td>
      <td className="py-2 pr-4">{table.active ? 'Active' : 'Disabled'}</td>
      <td className="py-2 pr-4">
        <div
          role="img"
          aria-label={`QR code for ${table.label}`}
          className={`w-24 rounded bg-white p-1 ${table.active ? '' : 'opacity-40'}`}
          dangerouslySetInnerHTML={{ __html: table.qr.svg }}
        />
        <Link
          href={`/t/${table.qr_code}`}
          target="_blank"
          aria-label={`Open ${table.label} customer page`}
          className="mt-1 inline-block underline"
        >
          Open
        </Link>
        <p className="max-w-40 break-all text-xs text-neutral-500">{table.qr.url}</p>
      </td>
      <td className="flex gap-2 py-2">
        <form action={setTableActive.bind(null, table.id, !table.active)}>
          <button className="btn-secondary" aria-label={`${toggleLabel} ${table.label}`}>{toggleLabel}</button>
        </form>
        <form action={regenerateQrCode.bind(null, table.id)}>
          <ConfirmSubmit
            message={`Make a new QR code for ${table.label}? The old printed code will stop working.`}
            className="btn-secondary"
            aria-label={`New code for ${table.label}`}
          >
            New code
          </ConfirmSubmit>
        </form>
      </td>
    </tr>
  )
}
