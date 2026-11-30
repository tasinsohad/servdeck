'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { GENERIC_ERROR, fail, parseId } from '@/lib/actions'
import { firstIssue } from '@/lib/forms'
import { billError } from '@/lib/bill/errors'
import { customerMenuSchema } from '@/lib/menu/parse'
import type { CustomerMenu } from '@/lib/menu/types'
import { buildOrder, rpcLines } from '@/lib/orders/build'
import { placeOrderRpcFailure, staffOrderError } from '@/lib/orders/errors'
import { staffPlacedOrderSchema } from '@/lib/orders/schemas'
import {
  STAFF_ORDER_LINES,
  STAFF_ORDER_PAUSED,
  staffOrderTargetSchema,
  targetArgs,
  type StaffOrderResult,
  type StaffOrderTarget,
} from '@/lib/orders/staff-order'

/** The staff picker's menu: the guest menu (both names, sizes, extras, sold-out dishes) of this restaurant. */
export async function loadStaffMenu(): Promise<{ ok: true; menu: CustomerMenu } | { ok: false; error: string }> {
  const staff = await requireStaff(['waiter', 'manager'])
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_staff_menu', { p_restaurant_id: staff.restaurantId })
  if (error) return { ok: false, error: staffOrderError(error) ?? fail('load staff menu', error) }
  const parsed = customerMenuSchema.safeParse(data)
  if (!parsed.success) return { ok: false, error: fail('read staff menu', { message: parsed.error.message }) }
  return { ok: true, menu: parsed.data }
}

/**
 * A waiter or manager places an order. The cart is checked with the guest menu's own rules first (for per-line
 * messages); place_staff_order() then prices it from the menu again and puts it straight into the kitchen. The
 * request id is made once per cart in the picker, so a repeated tap returns the same order.
 */
export async function placeStaffOrder(input: {
  requestId: string
  target: StaffOrderTarget
  lines: unknown
}): Promise<StaffOrderResult> {
  const staff = await requireStaff(['waiter', 'manager'])
  const requestId = parseId(input?.requestId)
  if (!requestId) return { ok: false, error: GENERIC_ERROR }
  const target = staffOrderTargetSchema.safeParse(input?.target)
  if (!target.success) return { ok: false, error: firstIssue(target.error) }

  const supabase = await createClient()
  const { data: menuData, error: menuError } = await supabase.rpc('get_staff_menu', { p_restaurant_id: staff.restaurantId })
  if (menuError) return { ok: false, error: staffOrderError(menuError) ?? fail('read menu for staff order', menuError) }
  const menu = customerMenuSchema.safeParse(menuData)
  if (!menu.success) return { ok: false, error: fail('parse menu for staff order', { message: menu.error.message }) }
  if (menu.data.restaurant.orderingPaused) return { ok: false, error: STAFF_ORDER_PAUSED }
  const built = buildOrder(menu.data, input.lines)
  if (!built.ok) {
    return built.reason === 'invalid'
      ? { ok: false, error: GENERIC_ERROR }
      : { ok: false, error: STAFF_ORDER_LINES, problems: built.problems }
  }

  const { data, error } = await supabase.rpc('place_staff_order', {
    p_restaurant_id: staff.restaurantId,
    p_request_id: requestId,
    p_lines: rpcLines(built.lines),
    ...targetArgs(target.data),
  })
  revalidatePath('/app/live')
  revalidatePath('/app/kitchen')
  revalidatePath('/app')
  if (error) {
    const failure = placeOrderRpcFailure(error, built.lines)
    if (failure?.error === 'lines') return { ok: false, error: STAFF_ORDER_LINES, problems: failure.problems }
    return { ok: false, error: billError(error) ?? fail('place staff order', error) }
  }
  const placed = staffPlacedOrderSchema.safeParse(data)
  if (!placed.success) return { ok: false, error: fail('read staff order', { message: placed.error.message }) }
  return { ok: true, orderId: placed.data.orderId, orderNo: placed.data.orderNo }
}
