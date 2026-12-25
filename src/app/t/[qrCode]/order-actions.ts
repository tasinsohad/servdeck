'use server'

import { revalidatePath } from 'next/cache'
import { runAfterResponse } from '@/lib/after-response'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { fail, parseId, parseQrCode } from '@/lib/actions'
import { customerMenuSchema } from '@/lib/menu/parse'
import { buildOrder } from '@/lib/orders/build'
import { placeOrderRpcFailure, type FetchTabResult, type PlaceOrderResult } from '@/lib/orders/errors'
import { ensureGuestDeviceId } from '@/lib/orders/guest-device'
import { placedOrderSchema } from '@/lib/orders/schemas'
import { notifyPendingOrder } from '@/lib/push/notify'
import { extractQrCodeFromScan } from '@/lib/qr/scan'
import { loadTab } from './load'

/** What the retry probe (no lines) normally hears for a request that never placed an order. */
const PROBE_REFUSALS = new Set(['invalid_lines', 'ordering_paused', 'table_inactive', 'visit_locked'])

/**
 * Places the cart as an order for the table behind qrCode. Every price comes from the menu read here,
 * never from the browser: place_order() is executable by the service role only, so this action is the
 * one place that decides what an order costs. The same requestId always returns the same order: a retry
 * after a lost response gets the existing order even if the menu has changed or ordering was paused since,
 * because place_order() looks the request up before it checks anything else (see existingOrderId).
 * A new table's first order waiting for confirmation is pushed to the waiters on shift after the response.
 */
export async function placeOrder(qrCode: string, requestId: string, lines: unknown): Promise<PlaceOrderResult> {
  const code = parseQrCode(qrCode)
  if (!code) return { ok: false, error: 'inactive' }
  const id = parseId(requestId)
  if (!id) return { ok: false, error: 'invalid' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_menu_by_qr', { p_code: code })
  if (error) {
    fail('read menu for order', error)
    return { ok: false, error: 'failed' }
  }
  const parsed = customerMenuSchema.nullable().safeParse(data)
  if (!parsed.success) {
    fail('parse menu for order', { message: parsed.error.message })
    return { ok: false, error: 'failed' }
  }
  const menu = parsed.data
  if (!menu) return { ok: false, error: 'inactive' }
  const built = menu.restaurant.orderingPaused ? null : buildOrder(menu, lines)
  if (built && !built.ok && built.reason === 'invalid') return { ok: false, error: 'invalid' }
  if (!built || !built.ok) {
    // Nothing orderable now. A retry of an order that already went through still succeeds.
    const existing = await existingOrderId(code, id)
    if (existing) return { ok: true, orderId: existing }
    if (!built) return { ok: false, error: 'paused' }
    return { ok: false, error: 'lines', problems: built.reason === 'lines' ? built.problems : [] }
  }

  const deviceId = await ensureGuestDeviceId()
  const { data: placed, error: placeError } = await createAdminClient().rpc('place_order', {
    p_code: code,
    p_request_id: id,
    p_lines: built.lines.map((line) => line.payload),
    ...(deviceId ? { p_device_id: deviceId } : {}),
  })
  if (placeError) {
    const failure = placeOrderRpcFailure(placeError, built.lines)
    if (failure) return { ok: false, ...failure }
    fail('place order', placeError)
    return { ok: false, error: 'failed' }
  }
  const result = placedOrderSchema.safeParse(placed)
  if (!result.success) {
    fail('read placed order', { message: result.error.message })
    return { ok: false, error: 'failed' }
  }
  const { orderId, status, duplicate } = result.data
  if (status === 'pending_confirm' && !duplicate) await runAfterResponse(() => notifyPendingOrder(orderId))
  return { ok: true, orderId }
}

/**
 * The order a retried request already placed, if any. place_order() with no lines returns the existing order
 * for a known request id (duplicate) and otherwise refuses (invalid_lines, ordering_paused, ...), which
 * places nothing. Null for anything but a duplicate; request_conflict and unexpected errors are logged.
 */
async function existingOrderId(qrCode: string, requestId: string): Promise<string | null> {
  const { data, error } = await createAdminClient().rpc('place_order', {
    p_code: qrCode,
    p_request_id: requestId,
    p_lines: [],
  })
  if (error) {
    if (!PROBE_REFUSALS.has(error.message)) fail('order retry probe', error)
    return null
  }
  const result = placedOrderSchema.safeParse(data)
  if (!result.success) {
    fail('read order retry probe', { message: result.error.message })
    return null
  }
  return result.data.duplicate ? result.data.orderId : null
}

/**
 * A guest's first visit: gives the browser its anonymous id and joins it to the table's open tab, if any. Sent by the
 * page once it is shown (guest-device.tsx). Until then the guest is treated like a phone never seen before, which is
 * what they are; ordering, help and unlocking make the id themselves when it is still missing.
 */
export async function joinTable(qrCode: string): Promise<void> {
  const code = parseQrCode(qrCode)
  if (!code || !(await ensureGuestDeviceId())) return
  try {
    await loadTab(code)
  } catch (error) {
    fail('join table', error instanceof Error ? error : { message: String(error) })
  }
}

/** The customer's tab, polled by My table and the Help button. Says whether the code stopped working or the read failed. */
export async function fetchTab(qrCode: string): Promise<FetchTabResult> {
  const code = parseQrCode(qrCode)
  if (!code) return { ok: false, reason: 'inactive' }
  try {
    const snapshot = await loadTab(code)
    return snapshot ? { ok: true, snapshot } : { ok: false, reason: 'inactive' }
  } catch (error) {
    fail('read tab', error instanceof Error ? error : { message: String(error) })
    return { ok: false, reason: 'failed' }
  }
}

export type UnlockQrResult =
  | { ok: true; code: string; switched: boolean }
  | { ok: false; error: 'invalid_qr' | 'inactive' | 'failed' }

/**
 * Unlocks a closed or idle-locked visit using a QR code scanned inside the web portal's built-in camera scanner.
 * Grants a fresh unlock window for the scanned table and clears any idle lock on an open tab at that table.
 */
export async function unlockTableWithQr(scannedText: unknown, currentQrCode?: string): Promise<UnlockQrResult> {
  const scannedCode = typeof scannedText === 'string' ? extractQrCodeFromScan(scannedText) : null
  if (!scannedCode) return { ok: false, error: 'invalid_qr' }

  const deviceId = await ensureGuestDeviceId()
  if (!deviceId) return { ok: false, error: 'failed' }

  const { data, error } = await createAdminClient().rpc('unlock_table_with_qr', {
    p_code: scannedCode,
    p_device_id: deviceId,
  })
  if (error) {
    if (error.message === 'table_inactive') return { ok: false, error: 'inactive' }
    fail('unlock table with qr', error)
    return { ok: false, error: 'failed' }
  }
  const code = typeof (data as { code?: unknown } | null)?.code === 'string' ? (data as { code: string }).code : scannedCode
  revalidatePath(`/t/${code}`)
  revalidatePath(`/t/${code}/table`)
  if (currentQrCode && currentQrCode !== code) {
    revalidatePath(`/t/${currentQrCode}`)
    revalidatePath(`/t/${currentQrCode}/table`)
  }
  return { ok: true, code, switched: Boolean(currentQrCode && currentQrCode !== code) }
}
