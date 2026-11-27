'use client'

import { useActionState } from 'react'
import { updateSettings } from './actions'
import { Field, Checkbox } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'
import type { Settings } from '@/lib/validation'

export function SettingsForm({ initial }: { initial: Settings }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(updateSettings, {})
  const v = state.values
  return (
    <form key={formKey(state, initial)} action={formAction} aria-label="Restaurant settings" className="space-y-4">
      <Field label="Restaurant name" name="name" defaultValue={v?.name ?? initial.name} required />
      <div>
        <Field
          label="Default wait time (minutes)"
          name="defaultWaitMinutes"
          type="number"
          inputMode="numeric"
          defaultValue={v?.defaultWaitMinutes ?? initial.defaultWaitMinutes}
        />
        <p className="mt-1 text-sm text-neutral-500">
          Customers see a countdown from this time when the kitchen accepts their order.
        </p>
      </div>
      <Checkbox
        label="Waiter confirms a new table's first order"
        name="confirmFirstOrder"
        defaultChecked={v ? v.confirmFirstOrder === 'on' : initial.confirmFirstOrder}
      />
      <Checkbox
        label="Pause ordering (menu stays visible)"
        name="orderingPaused"
        defaultChecked={v ? v.orderingPaused === 'on' : initial.orderingPaused}
      />
      <FormMessage state={state} />
      <button disabled={pending} className="btn">Save settings</button>
    </form>
  )
}
