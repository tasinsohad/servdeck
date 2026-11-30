'use server'

import { revalidatePath } from 'next/cache'
import { CUSTOMER_MENU_TAG, STAFF_MENU_TAG, invalidateTag } from '@/lib/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { fail, parseId, GENERIC_ERROR } from '@/lib/actions'
import type { FormState } from '@/lib/forms'
import { staffOrderError } from '@/lib/orders/errors'

// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function setDishAvailability(itemId: string, available: boolean, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['kitchen', 'manager'])
  const id = parseId(itemId)
  if (!id || typeof available !== 'boolean') return { error: 'Dish not found. It may have been deleted.' }

  const supabase = await createClient()
  const { error } = await supabase.rpc('set_dish_available', { p_item_id: id, p_available: available })
  if (error) return { error: staffOrderError(error) ?? fail('set dish availability', error) }

  invalidateTag(CUSTOMER_MENU_TAG, STAFF_MENU_TAG)
  revalidatePath('/app/kitchen')
  revalidatePath('/app/menu')
  return {}
}

/**
 * A printer station asks to print an order's ticket: true for exactly one station per order (claim_kitchen_ticket).
 * No revalidation: the claim changes the order row, and Live updates refresh every board.
 */
export async function claimTicket(
  orderId: string,
  deviceId: string,
): Promise<{ ok: true; print: boolean } | { ok: false; error: string }> {
  await requireStaff(['kitchen', 'manager'])
  const id = parseId(orderId)
  if (!id || typeof deviceId !== 'string' || deviceId.length < 1 || deviceId.length > 64) {
    return { ok: false, error: GENERIC_ERROR }
  }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('claim_kitchen_ticket', { p_order_id: id, p_device_id: deviceId })
  if (error) return { ok: false, error: staffOrderError(error) ?? fail('claim kitchen ticket', error) }
  return { ok: true, print: data === true }
}
