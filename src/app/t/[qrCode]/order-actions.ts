'use server'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { fail, parseId } from '@/lib/actions'
import { customerMenuSchema } from '@/lib/menu/parse'
import { buildOrder } from '@/lib/orders/build'
import { placeOrderRpcFailure, type FetchTabResult, type PlaceOrderResult } from '@/lib/orders/errors'
import { placedOrderSchema } from '@/lib/orders/schemas'
import { loadTab } from './load'

/**
 * Places the cart as an order for the table behind qrCode. Every price comes from the menu read here,
 * never from the browser: place_order() is executable by the service role only, so this action is the
 * one place that decides what an order costs. The same requestId always returns the same order.
 */
export async function placeOrder(qrCode: string, requestId: string, lines: unknown): Promise<PlaceOrderResult> {
  if (typeof qrCode !== 'string') return { ok: false, error: 'inactive' }
  const id = parseId(requestId)
  if (!id) return { ok: false, error: 'invalid' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_menu_by_qr', { p_code: qrCode })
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
  if (menu.restaurant.orderingPaused) return { ok: false, error: 'paused' }

  const built = buildOrder(menu, lines)
  if (!built.ok) {
    return built.reason === 'lines'
      ? { ok: false, error: 'lines', problems: built.problems }
      : { ok: false, error: 'invalid' }
  }

  const { data: placed, error: placeError } = await createAdminClient().rpc('place_order', {
    p_code: qrCode,
    p_request_id: id,
    p_lines: built.lines.map((line) => line.payload),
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
  return { ok: true, orderId: result.data.orderId }
}

/** The customer's tab, polled by My table. { ok: false } when the code stopped working or the read failed. */
export async function fetchTab(qrCode: string): Promise<FetchTabResult> {
  if (typeof qrCode !== 'string') return { ok: false }
  try {
    const snapshot = await loadTab(qrCode)
    return snapshot ? { ok: true, snapshot } : { ok: false }
  } catch (error) {
    fail('read tab', error instanceof Error ? error : { message: String(error) })
    return { ok: false }
  }
}
