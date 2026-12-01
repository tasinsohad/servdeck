'use client'

import { useActionState } from 'react'
import { useT } from '@/components/staff-text'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { formatShiftRange, type ShiftSource } from '@/lib/staff/shift'
import { setOnShift } from './help/actions'

/** A waiter's manual shift switch. Can pause an automated schedule if the waiter is absent. */
export function OnShiftToggle({
  onShift,
  shiftSource = 'manual',
  effectiveShiftStart = null,
  effectiveShiftEnd = null,
}: {
  onShift: boolean
  shiftSource?: ShiftSource
  effectiveShiftStart?: string | null
  effectiveShiftEnd?: string | null
}) {
  const t = useT()
  const [state, action, pending] = useActionState<FormState, FormData>(setOnShift.bind(null, !onShift), {})
  const range = formatShiftRange(effectiveShiftStart, effectiveShiftEnd)
  const note =
    shiftSource === 'override_off'
      ? t.live.shiftStatusOffOverride
      : shiftSource === 'override_on'
        ? t.live.shiftStatusManualOn
        : range
          ? t.live.shiftStatusAutoOn(range)
          : null

  return (
    <form action={action} className="flex items-center gap-2">
      <button
        aria-pressed={onShift}
        disabled={pending}
        className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
          onShift ? 'border-brand bg-brand-tint text-brand-strong' : 'border-line bg-white text-neutral-600 hover:bg-mist'
        }`}
      >
        <span
          aria-hidden
          className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${onShift ? 'bg-brand' : 'bg-neutral-300'}`}
        >
          <span className={`absolute h-3 w-3 rounded-full bg-white shadow transition-transform ${onShift ? 'translate-x-3.5' : 'translate-x-0.5'}`} />
        </span>
        {t.live.onShift}
      </button>
      {note && <span className="text-xs font-medium text-neutral-500 max-sm:hidden">{note}</span>}
      <FormMessage state={state} />
    </form>
  )
}
