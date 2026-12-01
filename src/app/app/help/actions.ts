'use server'

import { revalidatePath } from 'next/cache'
import { STAFF_TEAM_TAG, invalidateTag } from '@/lib/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { fail, parseId } from '@/lib/actions'
import { formValues, type FormState } from '@/lib/forms'
import { staffOrderError } from '@/lib/orders/errors'
import { parseShiftTimePair } from '@/lib/staff/shift'

const CALL_NOT_FOUND = 'Call not found. It may already be finished.'

type RpcCall = PromiseLike<{ error: { code?: string; message: string } | null }>

/** Runs one help-call RPC and re-renders the screens that list calls (the current one in this response). */
async function run(context: string, call: RpcCall): Promise<FormState> {
  const { error } = await call
  revalidatePath('/app/live')
  revalidatePath('/app')
  if (error) return { error: staffOrderError(error) ?? fail(context, error) }
  return {}
}

// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function claimHelpCall(callId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['waiter', 'manager'])
  const id = parseId(callId)
  if (!id) return { error: CALL_NOT_FOUND }
  const supabase = await createClient()
  return run('claim help call', supabase.rpc('claim_help_call', { p_call_id: id }))
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function completeHelpCall(callId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['waiter', 'manager'])
  const id = parseId(callId)
  if (!id) return { error: CALL_NOT_FOUND }
  const supabase = await createClient()
  return run('complete help call', supabase.rpc('complete_help_call', { p_call_id: id }))
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function setOnShift(onShift: boolean, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff()
  if (typeof onShift !== 'boolean') return { error: 'Choose on shift or off shift.' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('set_my_on_shift', { p_on_shift: onShift })
  if (error) return { error: staffOrderError(error) ?? fail('set on shift', error) }
  invalidateTag(STAFF_TEAM_TAG)
  revalidatePath('/app', 'layout')
  return {}
}

/** Waiter updates or clears their own automated shift window; immediately recomputes on-shift status. */
export async function setMyShiftSchedule(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff(['waiter'])
  const clearing = form.get('clear') === '1'
  const parsed = clearing
    ? ({ ok: true, start: null, end: null } as const)
    : parseShiftTimePair(form.get('shiftStart'), form.get('shiftEnd'))
  if (!parsed.ok) return { error: parsed.error, values: formValues(form) }

  const supabase = await createClient()
  const { error } = await supabase.rpc('set_my_shift_schedule', {
    p_start: parsed.start as string,
    p_end: parsed.end as string,
  })
  if (error) return { error: staffOrderError(error) ?? fail('set my shift schedule', error), values: formValues(form) }
  invalidateTag(STAFF_TEAM_TAG)
  revalidatePath('/app', 'layout')
  return { message: parsed.start ? 'Shift schedule saved' : 'Shift schedule cleared' }
}
