'use client'

import { useActionState } from 'react'
import { useT } from '@/components/staff-text'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { setOnShift } from './help/actions'

/** A waiter's own switch. Waiters on shift get push notifications for help calls and ready orders. */
export function OnShiftToggle({ onShift }: { onShift: boolean }) {
  const t = useT()
  const [state, action, pending] = useActionState<FormState, FormData>(setOnShift.bind(null, !onShift), {})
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
      <FormMessage state={state} />
    </form>
  )
}
