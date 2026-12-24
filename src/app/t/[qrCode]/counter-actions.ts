'use server'

import { cookies } from 'next/headers'
import { runAfterResponse } from '@/lib/after-response'
import { fail, parseId, parseQrCode } from '@/lib/actions'
import { customerMenuSchema } from '@/lib/menu/parse'
import { buildOrder, rpcLines, type LineProblem } from '@/lib/orders/build'
import { placeOrderRpcFailure, type PlaceOrderError } from '@/lib/orders/errors'
import { parseParcelSnapshot, type ParcelSnapshot } from '@/lib/orders/parcels'
import { takeawayPlacedSchema } from '@/lib/orders/schemas'
import { notifyPendingOrder } from '@/lib/push/notify'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

const COUNTER_DEVICE_COOKIE = 'servdeck_counter_device'
const COOKIE_MAX_AGE = 60 * 60 * 24 * 30
const PHONE_PATTERN = /^[0-9+ -]{6,20}$/

export type CounterOrderError = PlaceOrderError | 'customer_name' | 'customer_phone'

export type CounterOrderResult =
  | { ok: true; orderId: string; parcelNo: number; token: string }
  | { ok: false; error: CounterOrderError; problems?: LineProblem[] }

export type FetchParcelResult =
  | { ok: true; snapshot: ParcelSnapshot }
  | { ok: false; reason: 'not_found' | 'failed' }

const PROBE_REFUSALS = new Set(['invalid_lines', 'ordering_paused', 'table_inactive', 'too_soon', 'rate_limited'])

function validateCustomer(
  customer: { name?: unknown; phone?: unknown } | undefined,
): { ok: true; name: string; phone: string } | { ok: false; error: 'customer_name' | 'customer_phone' } {
  const name = typeof customer?.name === 'string' ? customer.name.trim() : ''
  if (name.length === 0 || Array.from(name).length > 60) return { ok: false, error: 'customer_name' }
  const phone = typeof customer?.phone === 'string' ? customer.phone.trim() : ''
  if (phone !== '' && !PHONE_PATTERN.test(phone)) return { ok: false, error: 'customer_phone' }
  return { ok: true, name, phone }
}

async function counterDeviceId(): Promise<string> {
  const store = await cookies()
  const existing = parseId(store.get(COUNTER_DEVICE_COOKIE)?.value)
  if (existing) return existing
  const created = crypto.randomUUID()
  store.set(COUNTER_DEVICE_COOKIE, created, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/p',
    maxAge: COOKIE_MAX_AGE,
    secure: process.env.NODE_ENV === 'production',
  })
  return created
}

/**
 * Places a takeaway parcel order from the counter QR. Every price comes from the restaurant's counter menu read here.
 * Each new requestId opens a new parcel tied to the guest's browser cookie and returns its private tracking token.
 */
export async function placeCounterOrder(
  codeInput: string,
  requestId: string,
  customer: { name?: unknown; phone?: unknown },
  lines: unknown,
): Promise<CounterOrderResult> {
  const code = parseQrCode(codeInput)
  if (!code) return { ok: false, error: 'inactive' }
  const id = parseId(requestId)
  if (!id) return { ok: false, error: 'invalid' }
  const checkedCustomer = validateCustomer(customer)
  if (!checkedCustomer.ok) return checkedCustomer

  const deviceId = await counterDeviceId()
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_menu_by_counter_qr', { p_code: code })
  if (error) {
    fail('read counter menu for order', error)
    return { ok: false, error: 'failed' }
  }
  const parsed = customerMenuSchema.nullable().safeParse(data)
  if (!parsed.success) {
    fail('parse counter menu for order', { message: parsed.error.message })
    return { ok: false, error: 'failed' }
  }
  const menu = parsed.data
  if (!menu) return { ok: false, error: 'inactive' }
  const built = menu.restaurant.orderingPaused ? null : buildOrder(menu, lines)
  if (built && !built.ok && built.reason === 'invalid') return { ok: false, error: 'invalid' }
  if (!built || !built.ok) {
    const existing = await existingTakeawayOrder(code, id, deviceId)
    if (existing) return { ok: true, ...existing }
    if (!built) return { ok: false, error: 'paused' }
    return { ok: false, error: 'lines', problems: built.reason === 'lines' ? built.problems : [] }
  }

  const { data: placed, error: placeError } = await createAdminClient().rpc('place_takeaway_order', {
    p_code: code,
    p_request_id: id,
    p_device: deviceId,
    p_name: checkedCustomer.name,
    p_phone: checkedCustomer.phone,
    p_lines: rpcLines(built.lines),
  })
  if (placeError) {
    if (placeError.message === 'invalid_customer') return { ok: false, error: 'customer_name' }
    const failure = placeOrderRpcFailure(placeError, built.lines)
    if (failure) return { ok: false, ...failure }
    fail('place takeaway order', placeError)
    return { ok: false, error: 'failed' }
  }
  const result = takeawayPlacedSchema.safeParse(placed)
  if (!result.success) {
    fail('read placed takeaway order', { message: result.error.message })
    return { ok: false, error: 'failed' }
  }
  const { orderId, parcelNo, token, status, duplicate } = result.data
  if (status === 'pending_confirm' && !duplicate) await runAfterResponse(() => notifyPendingOrder(orderId))
  return { ok: true, orderId, parcelNo, token }
}

async function existingTakeawayOrder(
  code: string,
  requestId: string,
  deviceId: string,
): Promise<{ orderId: string; parcelNo: number; token: string } | null> {
  const { data, error } = await createAdminClient().rpc('place_takeaway_order', {
    p_code: code,
    p_request_id: requestId,
    p_device: deviceId,
    p_name: '',
    p_phone: '',
    p_lines: [],
  })
  if (error) {
    if (!PROBE_REFUSALS.has(error.message)) fail('takeaway retry probe', error)
    return null
  }
  const result = takeawayPlacedSchema.safeParse(data)
  if (!result.success || !result.data.duplicate) return null
  return { orderId: result.data.orderId, parcelNo: result.data.parcelNo, token: result.data.token }
}

/** Polled by the guest parcel status page (/p/<code>/<token>). */
export async function fetchParcel(tokenInput: string): Promise<FetchParcelResult> {
  const token = parseId(tokenInput)
  if (!token) return { ok: false, reason: 'not_found' }
  try {
    const supabase = await createClient()
    const { data, error } = await supabase.rpc('get_parcel_by_token', { p_token: token })
    if (error) throw error
    const snapshot = parseParcelSnapshot(data)
    return snapshot ? { ok: true, snapshot } : { ok: false, reason: 'not_found' }
  } catch (error) {
    fail('read parcel', error instanceof Error ? error : { message: String(error) })
    return { ok: false, reason: 'failed' }
  }
}
