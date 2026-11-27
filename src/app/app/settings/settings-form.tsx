'use client'

import { useActionState } from 'react'
import { updateSettings } from './actions'
import { Field, Checkbox } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { formKey, type FormState } from '@/lib/forms'
import { ORDERING_LOCKED_MESSAGE } from '@/lib/limits'
import type { Settings } from '@/lib/validation'

export function SettingsForm({ initial, orderingLocked }: { initial: Settings; orderingLocked: boolean }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(updateSettings, {})
  const v = state.values
  return (
    <form key={formKey(state, initial)} action={formAction} aria-label="Restaurant settings" className="space-y-5">
      <Field label="Restaurant name" name="name" defaultValue={v?.name ?? initial.name} required />
      <div>
        <Field
          label="Default wait time (minutes)"
          name="defaultWaitMinutes"
          type="number"
          inputMode="numeric"
          defaultValue={v?.defaultWaitMinutes ?? initial.defaultWaitMinutes}
        />
        <p className="mt-1 text-sm text-muted">
          Customers see a countdown from this time when the kitchen accepts their order.
        </p>
      </div>
      <div className="space-y-1 rounded-lg border border-line bg-mist/50 p-3">
      <Checkbox
        label="Waiter confirms a new table's first order"
        name="confirmFirstOrder"
        defaultChecked={v ? v.confirmFirstOrder === 'on' : initial.confirmFirstOrder}
      />
      {orderingLocked ? (
        <div>
          {/* Locked by Servdeck: submit "paused" unchanged so the rest of the form still saves. */}
          <input type="hidden" name="orderingPaused" value="on" />
          <p className="flex items-center gap-2.5 text-sm text-neutral-600">
            <input type="checkbox" checked disabled readOnly aria-hidden />
            <span>Ordering is paused</span>
          </p>
          <p className="mt-1 text-sm font-medium text-amber-800">{ORDERING_LOCKED_MESSAGE}</p>
        </div>
      ) : (
        <Checkbox
          label="Pause ordering (menu stays visible)"
          name="orderingPaused"
          defaultChecked={v ? v.orderingPaused === 'on' : initial.orderingPaused}
        />
      )}
      </div>
      <FormMessage state={state} />
      <button disabled={pending} className="btn-action">Save settings</button>
    </form>
  )
}
