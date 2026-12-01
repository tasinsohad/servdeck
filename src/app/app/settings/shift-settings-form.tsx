'use client'

import { useActionState } from 'react'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import { formKey, type FormState } from '@/lib/forms'
import { toTimeInput } from '@/lib/staff/shift'
import { updateDefaultShift } from './actions'

export function ShiftSettingsForm({
  defaultShiftStart,
  defaultShiftEnd,
}: {
  defaultShiftStart: string | null
  defaultShiftEnd: string | null
}) {
  const t = useT()
  const [state, formAction, pending] = useActionState<FormState, FormData>(updateDefaultShift, {})
  const start = state.values?.defaultShiftStart ?? toTimeInput(defaultShiftStart)
  const end = state.values?.defaultShiftEnd ?? toTimeInput(defaultShiftEnd)
  const hasSchedule = Boolean(toTimeInput(defaultShiftStart) && toTimeInput(defaultShiftEnd))

  return (
    <form
      key={formKey(state, { start: defaultShiftStart ?? '', end: defaultShiftEnd ?? '' })}
      action={formAction}
      aria-label={t.settings.shiftTitle}
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.settings.shiftStart} name="defaultShiftStart" type="time" defaultValue={start} />
        <Field label={t.settings.shiftEnd} name="defaultShiftEnd" type="time" defaultValue={end} />
      </div>
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-2">
        <button disabled={pending} className="btn-action">
          {t.settings.saveShift}
        </button>
        {hasSchedule && (
          <button
            type="submit"
            name="clear"
            value="1"
            disabled={pending}
            className="btn-secondary"
          >
            {t.settings.clearShift}
          </button>
        )}
      </div>
    </form>
  )
}
