'use client'

import { useActionState, useState } from 'react'
import { useT } from '@/components/staff-text'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'
import { MAX_REASON } from '@/lib/orders/schemas'
import { rejectOrder } from './actions'

/** "Reject" opens a reason field (type one or pick a suggestion). The customer sees the reason. */
export function RejectOrderForm({
  orderId,
  dark = false,
  onReject,
}: {
  orderId: string
  dark?: boolean
  onReject?: () => void
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [state, action, pending] = useActionState<FormState, FormData>(async (prev, form) => {
    onReject?.()
    return rejectOrder(orderId, prev, form)
  }, {})
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`min-h-11 rounded-lg px-3 text-sm font-medium transition-colors ${
          dark ? 'text-slate-400 hover:text-slate-100' : 'text-neutral-500 hover:text-red-700'
        }`}
      >
        {t.orders.reject}
      </button>
    )
  }
  const listId = `reject-reasons-${orderId}`
  return (
    <form
      key={formKey(state)}
      action={action}
      aria-label={t.orders.rejectOrder}
      className={`w-full space-y-2 ${dark ? '[&_label>span]:text-slate-300' : ''}`}
    >
      <Field
        label={t.orders.reason}
        name="reason"
        list={listId}
        maxLength={MAX_REASON}
        required
        defaultValue={state.values?.reason ?? ''}
        className={
          dark
            ? 'w-full rounded-lg border border-slate-600 bg-[#0B1220] px-3 py-2 text-base text-slate-50 focus:border-emerald-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500'
            : undefined
        }
      />
      <datalist id={listId}>
        {t.orders.quickReasons.map((reason) => (
          <option key={reason} value={reason} />
        ))}
      </datalist>
      <div className="flex gap-2">
        <button
          disabled={pending}
          className={
            dark
              ? 'inline-flex min-h-11 items-center rounded-lg bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50'
              : 'btn-danger min-h-11'
          }
        >
          {t.orders.confirmRejection}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className={
            dark
              ? 'min-h-11 rounded-lg px-3 text-sm font-medium text-slate-300 hover:text-white'
              : 'btn-secondary min-h-11'
          }
        >
          {t.common.cancel}
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  )
}
