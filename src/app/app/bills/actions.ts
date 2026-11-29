'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { fail, parseId } from '@/lib/actions'
import { formValues, type FormState } from '@/lib/forms'
import { MANAGER_ONLY_DISCOUNT, billError } from '@/lib/bill/errors'
import { TAB_NOT_FOUND } from '@/lib/orders/errors'
import { billReceipt, type ReceiptDoc } from '@/lib/print/receipt'
import {
  billForPrintSchema,
  billPreviewSchema,
  paidBillSchema,
  parseDiscountForm,
  payInputSchema,
  type BillPreview,
  type PayInput,
} from '@/lib/bill/schemas'

type DbError = { code?: string; message: string; details?: string | null }

function errorText(context: string, error: DbError): string {
  return billError(error) ?? fail(context, error)
}

/** Live tables, the bill panel: today's figures for an open tab and the payment methods that are on. */
export async function loadBill(sessionId: string): Promise<{ ok: true; preview: BillPreview } | { ok: false; error: string }> {
  await requireStaff(['waiter', 'manager'])
  const id = parseId(sessionId)
  if (!id) return { ok: false, error: TAB_NOT_FOUND }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_bill_preview', { p_session_id: id })
  if (error) return { ok: false, error: errorText('load bill', error) }
  const preview = billPreviewSchema.safeParse(data)
  if (!preview.success) return { ok: false, error: fail('read bill preview', { message: preview.error.message }) }
  return { ok: true, preview: preview.data }
}

/** A manager gives (or removes, kind "none") a whole-bill discount: percent or taka, with a reason. */
export async function setDiscount(
  sessionId: string,
  _prev: FormState,
  form: FormData,
): Promise<FormState & { preview?: BillPreview }> {
  const staff = await requireStaff(['waiter', 'manager'])
  if (staff.role !== 'manager') return { error: MANAGER_ONLY_DISCOUNT }
  const id = parseId(sessionId)
  if (!id) return { error: TAB_NOT_FOUND }
  const parsed = parseDiscountForm(form)
  if (!parsed.ok) return { error: parsed.error, values: formValues(form) }
  const discount = parsed.discount

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('set_bill_discount', {
    p_session_id: id,
    // null kind removes the discount; the generated types only know the non-null shape.
    p_kind: (discount?.kind ?? null) as string,
    p_value: (discount?.value ?? null) as number,
    p_reason: (discount?.reason ?? null) as string,
  })
  revalidatePath('/app/live')
  if (error) return { error: errorText('set discount', error), values: formValues(form) }
  const preview = billPreviewSchema.safeParse(data)
  if (!preview.success) return { error: fail('read bill preview', { message: preview.error.message }) }
  return { preview: preview.data }
}

/**
 * Pay & close: the payments must add up to the total the database computes. The request id is made once per
 * panel opening, so a repeated tap returns the same bill instead of a second one.
 */
export async function payBill(
  sessionId: string,
  input: PayInput,
): Promise<{ ok: true; billNo: number; total: number } | { ok: false; error: string; alreadyPaid?: true }> {
  await requireStaff(['waiter', 'manager'])
  const id = parseId(sessionId)
  if (!id) return { ok: false, error: TAB_NOT_FOUND }
  const parsed = payInputSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Check the payments and try again' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('pay_bill', {
    p_session_id: id,
    p_request_id: parsed.data.requestId.toLowerCase(),
    p_payments: parsed.data.payments,
  })
  revalidatePath('/app/kitchen')
  revalidatePath('/app/live')
  revalidatePath('/app')
  if (error) {
    // already_paid: someone else closed it first. Any other refusal means the panel may be out of date (a discount
    // given elsewhere, a payment method turned off), so it reloads the bill.
    const alreadyPaid = error.message === 'already_paid'
    return { ok: false, error: errorText('pay bill', error), ...(alreadyPaid ? { alreadyPaid: true as const } : {}) }
  }
  const paid = paidBillSchema.safeParse(data)
  if (!paid.success) return { ok: false, error: fail('read paid bill', { message: paid.error.message }) }
  return { ok: true, billNo: paid.data.billNo, total: paid.data.total }
}

/**
 * The receipt for Print via Bluetooth (the bill panel draws and sends it from the phone), in the staff member's
 * language: the same receipt as the print page. Any staff role, like the print page.
 */
export async function loadReceipt(sessionId: string): Promise<{ ok: true; doc: ReceiptDoc } | { ok: false; error: string }> {
  const staff = await requireStaff()
  const id = parseId(sessionId)
  if (!id) return { ok: false, error: TAB_NOT_FOUND }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_bill_for_print', { p_session_id: id })
  if (error) return { ok: false, error: errorText('load receipt', error) }
  const parsed = billForPrintSchema.safeParse(data)
  if (!parsed.success) return { ok: false, error: fail('read receipt', { message: parsed.error.message }) }
  return { ok: true, doc: billReceipt(parsed.data, staff.lang) }
}
