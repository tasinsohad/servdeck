'use client'

import { useActionState, useState } from 'react'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'
import { MAX_REASON } from '@/lib/orders/schemas'
import { rejectOrder } from './actions'

const QUICK_REASONS = ['Sold out', 'Kitchen is closing', 'Duplicate order']

/** "Reject" opens a reason field (type one or pick a suggestion). The customer sees the reason. */
export function RejectOrderForm({ orderId }: { orderId: string }) {
  const [open, setOpen] = useState(false)
  const [state, action, pending] = useActionState<FormState, FormData>(rejectOrder.bind(null, orderId), {})
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn-secondary">
        Reject
      </button>
    )
  }
  const listId = `reject-reasons-${orderId}`
  return (
    <form key={formKey(state)} action={action} aria-label="Reject order" className="w-full space-y-2">
      <Field
        label="Reason"
        name="reason"
        list={listId}
        maxLength={MAX_REASON}
        required
        defaultValue={state.values?.reason ?? ''}
      />
      <datalist id={listId}>
        {QUICK_REASONS.map((reason) => (
          <option key={reason} value={reason} />
        ))}
      </datalist>
      <div className="flex gap-2">
        <button disabled={pending} className="btn">
          Confirm rejection
        </button>
        <button type="button" onClick={() => setOpen(false)} className="btn-secondary">
          Cancel
        </button>
      </div>
      <FormMessage state={state} />
    </form>
  )
}
