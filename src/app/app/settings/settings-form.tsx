'use client'

import { useActionState } from 'react'
import { updateSettings } from './actions'
import { Field, Checkbox } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import type { Settings } from '@/lib/validation'

export function SettingsForm({ initial }: { initial: Settings }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(updateSettings, {})
  return (
    <form action={formAction} className="space-y-4">
      <Field label="Restaurant name" name="name" defaultValue={initial.name} required />
      <div>
        <Field
          label="Default wait time (minutes)"
          name="defaultWaitMinutes"
          type="number"
          inputMode="numeric"
          defaultValue={initial.defaultWaitMinutes}
        />
        <p className="mt-1 text-sm text-neutral-600">
          Customers see a countdown from this time when the kitchen accepts their order.
        </p>
      </div>
      <Checkbox
        label="Waiter confirms a new table's first order"
        name="confirmFirstOrder"
        defaultChecked={initial.confirmFirstOrder}
      />
      <Checkbox
        label="Pause ordering (menu stays visible)"
        name="orderingPaused"
        defaultChecked={initial.orderingPaused}
      />
      <FormMessage state={state} />
      <button disabled={pending} className="btn">Save settings</button>
    </form>
  )
}
