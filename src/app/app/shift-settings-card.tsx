'use client'

import { useActionState } from 'react'
import { Field } from '@/components/field'
import { FormMessage } from '@/components/form-message'
import { useT } from '@/components/staff-text'
import { formKey, type FormState } from '@/lib/forms'
import { formatShiftRange, toTimeInput, type ShiftSource } from '@/lib/staff/shift'
import { setMyShiftSchedule, setOnShift } from './help/actions'

type Props = {
  onShift: boolean
  shiftSource: ShiftSource
  shiftStart: string | null
  shiftEnd: string | null
  defaultShiftStart: string | null
  defaultShiftEnd: string | null
  effectiveShiftStart: string | null
  effectiveShiftEnd: string | null
  usesDefaultShift: boolean
}

export function ShiftSettingsCard({
  onShift,
  shiftSource,
  shiftStart,
  shiftEnd,
  defaultShiftStart,
  defaultShiftEnd,
  effectiveShiftStart,
  effectiveShiftEnd,
  usesDefaultShift,
}: Props) {
  const t = useT()
  const [scheduleState, scheduleAction, savingSchedule] = useActionState<FormState, FormData>(setMyShiftSchedule, {})
  const [toggleState, toggleAction, toggling] = useActionState<FormState, FormData>(
    setOnShift.bind(null, !onShift),
    {},
  )

  const defaultRange = formatShiftRange(defaultShiftStart, defaultShiftEnd)
  const effectiveRange = formatShiftRange(effectiveShiftStart, effectiveShiftEnd)
  const startVal = scheduleState.values?.shiftStart ?? toTimeInput(shiftStart ?? defaultShiftStart)
  const endVal = scheduleState.values?.shiftEnd ?? toTimeInput(shiftEnd ?? defaultShiftEnd)
  const hasPersonal = Boolean(toTimeInput(shiftStart) && toTimeInput(shiftEnd))

  return (
    <section aria-labelledby="waiter-shift-heading" className="card max-w-lg space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="waiter-shift-heading" className="text-base font-semibold text-ink">
            {t.live.myShiftTitle}
          </h2>
          <p className="mt-1 text-sm text-neutral-600">{t.live.myShiftHint}</p>
        </div>
        <span
          className={`chip ${
            onShift ? 'bg-brand-tint text-brand-strong' : 'border border-line bg-mist text-neutral-700'
          }`}
        >
          {onShift ? t.staffAdmin.onShift : t.staffAdmin.offShift}
        </span>
      </div>

      <p className="text-xs font-medium text-neutral-600">
        {shiftSource === 'override_off'
          ? t.live.shiftStatusOffOverride
          : shiftSource === 'override_on'
            ? t.live.shiftStatusManualOn
            : usesDefaultShift && defaultRange
              ? t.live.usingDefaultShift(defaultRange)
              : effectiveRange
                ? t.live.shiftStatusAutoOn(effectiveRange)
                : t.live.noAutoShift}
      </p>

      <form
        key={formKey(scheduleState, { start: shiftStart ?? '', end: shiftEnd ?? '' })}
        action={scheduleAction}
        className="space-y-3"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t.settings.shiftStart} name="shiftStart" type="time" defaultValue={startVal} />
          <Field label={t.settings.shiftEnd} name="shiftEnd" type="time" defaultValue={endVal} />
        </div>
        <FormMessage state={scheduleState} />
        <div className="flex flex-wrap gap-2">
          <button disabled={savingSchedule} className="btn-action">
            {t.settings.saveShift}
          </button>
          {hasPersonal && (
            <button type="submit" name="clear" value="1" disabled={savingSchedule} className="btn-secondary">
              {defaultRange ? t.staffAdmin.useRestaurantDefault : t.settings.clearShift}
            </button>
          )}
        </div>
      </form>

      <form action={toggleAction} className="border-t border-line pt-3">
        <button
          type="submit"
          disabled={toggling}
          className={onShift ? 'btn-secondary w-full justify-center' : 'btn-action w-full justify-center'}
        >
          {onShift ? t.live.absentTodayBtn : t.live.resumeShiftBtn}
        </button>
        <FormMessage state={toggleState} />
      </form>
    </section>
  )
}
