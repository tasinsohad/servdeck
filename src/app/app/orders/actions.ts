'use server'

import { revalidatePath } from 'next/cache'
import { runAfterResponse } from '@/lib/after-response'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { fail, parseId } from '@/lib/actions'
import { firstIssue, formValues, type FormState, type FormValues } from '@/lib/forms'
import { TAB_NOT_FOUND, WALKOUT_REASON_MESSAGE, staffOrderError } from '@/lib/orders/errors'
import { notifyOrderReady } from '@/lib/push/notify'
import { etaSchema, rejectReasonSchema } from '@/lib/orders/schemas'

const ORDER_NOT_FOUND = 'Order not found. It may have been removed.'

type RpcCall = PromiseLike<{ error: { code?: string; message: string } | null }>

/**
 * Runs one staff RPC and re-renders both live screens (the current one in this response), also on
 * failure, so a "someone already updated this order" error comes with the latest board.
 */
async function transition(context: string, call: RpcCall, values?: FormValues): Promise<FormState> {
  const { error } = await call
  revalidatePath('/app/kitchen')
  revalidatePath('/app/live')
  revalidatePath('/app')
  if (error) return { error: staffOrderError(error) ?? fail(context, error), values }
  return {}
}

export async function acceptOrder(orderId: string, _prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff(['kitchen', 'manager'])
  const id = parseId(orderId)
  if (!id) return { error: ORDER_NOT_FOUND }
  const eta = etaSchema.safeParse(form.get('eta'))
  if (!eta.success) return { error: firstIssue(eta.error) }
  const supabase = await createClient()
  return transition('accept order', supabase.rpc('accept_order', { p_order_id: id, p_eta_minutes: eta.data }))
}

export async function rejectOrder(orderId: string, _prev: FormState, form: FormData): Promise<FormState> {
  // Kitchen rejects placed orders, waiters reject orders waiting for confirmation: reject_order() decides.
  await requireStaff(['kitchen', 'waiter', 'manager'])
  const id = parseId(orderId)
  if (!id) return { error: ORDER_NOT_FOUND }
  const reason = rejectReasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const supabase = await createClient()
  return transition(
    'reject order',
    supabase.rpc('reject_order', { p_order_id: id, p_reason: reason.data }),
    formValues(form),
  )
}

// useActionState passes (prev, formData) after the bound id; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function markOrderReady(orderId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['kitchen', 'manager'])
  const id = parseId(orderId)
  if (!id) return { error: ORDER_NOT_FOUND }
  const supabase = await createClient()
  const state = await transition('mark order ready', supabase.rpc('mark_order_ready', { p_order_id: id }))
  // Sent from here once the RPC succeeded (never from a trigger).
  if (!state.error) await runAfterResponse(() => notifyOrderReady(id))
  return state
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function markOrderServed(orderId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['kitchen', 'waiter', 'manager'])
  const id = parseId(orderId)
  if (!id) return { error: ORDER_NOT_FOUND }
  const supabase = await createClient()
  return transition('mark order served', supabase.rpc('mark_order_served', { p_order_id: id }))
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function confirmOrder(orderId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['waiter', 'manager'])
  const id = parseId(orderId)
  if (!id) return { error: ORDER_NOT_FOUND }
  const supabase = await createClient()
  return transition('confirm order', supabase.rpc('confirm_order', { p_order_id: id }))
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function closeTabUnpaid(sessionId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['waiter', 'manager'])
  const id = parseId(sessionId)
  if (!id) return { error: TAB_NOT_FOUND }
  const supabase = await createClient()
  return transition('close tab without payment', supabase.rpc('close_session_unpaid', { p_session_id: id }))
}

/**
 * A walk-out (managers): guests ate and left without paying. Closes a tab whose orders are all served or rejected,
 * unpaid and with a reason; no bill is made.
 */
export async function closeWalkout(sessionId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['waiter', 'manager'])
  if (staff.role !== 'manager') return { error: 'Only a manager can close a table that has orders without payment' }
  const id = parseId(sessionId)
  if (!id) return { error: TAB_NOT_FOUND }
  const reason = String(form.get('reason') ?? '').trim()
  if (reason.length < 3 || reason.length > 140) return { error: WALKOUT_REASON_MESSAGE, values: formValues(form) }
  const supabase = await createClient()
  return transition(
    'close walk-out',
    supabase.rpc('close_session_walkout', { p_session_id: id, p_reason: reason }),
    formValues(form),
  )
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function handOverParcel(sessionId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['waiter', 'manager'])
  const id = parseId(sessionId)
  if (!id) return { error: TAB_NOT_FOUND }
  const supabase = await createClient()
  return transition('hand over parcel', supabase.rpc('hand_over_parcel', { p_session_id: id }))
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function unlockSessionOrdering(sessionId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['waiter', 'manager'])
  const id = parseId(sessionId)
  if (!id) return { error: TAB_NOT_FOUND }
  const supabase = await createClient()
  return transition('unlock session ordering', supabase.rpc('unlock_session_ordering', { p_session_id: id }))
}

/** A no-show (managers): a parcel with something to pay that nobody collected. Rounds in the kitchen are cancelled. */
export async function closeParcelUnpaid(sessionId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['waiter', 'manager'])
  if (staff.role !== 'manager') return { error: 'Only a manager can close a parcel without payment' }
  const id = parseId(sessionId)
  if (!id) return { error: TAB_NOT_FOUND }
  const reason = String(form.get('reason') ?? '').trim()
  if (reason.length < 3 || reason.length > 140) return { error: WALKOUT_REASON_MESSAGE, values: formValues(form) }
  const supabase = await createClient()
  return transition(
    'close parcel unpaid',
    supabase.rpc('close_parcel_unpaid', { p_session_id: id, p_reason: reason }),
    formValues(form),
  )
}
