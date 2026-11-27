'use client'

import { useActionState } from 'react'
import { FormMessage } from '@/components/form-message'
import type { FormState } from '@/lib/forms'
import { setOnShift } from './help/actions'

/** A waiter's own switch. Waiters on shift get push notifications for help calls and ready orders. */
export function OnShiftToggle({ onShift }: { onShift: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(setOnShift.bind(null, !onShift), {})
  return (
    <form action={action} className="flex items-center gap-2">
      <button
        aria-pressed={onShift}
        disabled={pending}
        className={`rounded-full px-3 py-1 text-sm ${onShift ? 'bg-green-700 text-white' : 'border border-neutral-300'}`}
      >
        <span aria-hidden>{onShift ? '● ' : '○ '}</span>
        On shift
      </button>
      <FormMessage state={state} />
    </form>
  )
}
