'use server'

import { revalidatePath } from 'next/cache'
import { CUSTOMER_MENU_TAG, invalidateTag } from '@/lib/cache'
import { adminFor, requestIp } from '@/lib/admin/auth'
import { adminRpcFailure } from '@/lib/admin/errors'
import { checkbox, reasonSchema } from '@/lib/admin/forms'
import { formatIsoDay } from '@/lib/admin/subscription-format'
import {
  assignPlanFormSchema,
  correctPaymentFormSchema,
  extendSubscriptionFormSchema,
  parseOptionalTaka,
  recordPaymentFormSchema,
  startTrialFormSchema,
} from '@/lib/admin/subscription-forms'
import { parseId } from '@/lib/actions'
import { firstIssue, formValues } from '@/lib/forms'
import { createAdminClient } from '@/lib/supabase/admin'
import type { AdminFormState } from '../../../admin-action-form'

function revalidateSubscriptionPaths(restaurantId: string) {
  invalidateTag(CUSTOMER_MENU_TAG)
  revalidatePath(`/admin/restaurants/${restaurantId}`)
  revalidatePath(`/admin/restaurants/${restaurantId}/subscription`)
  revalidatePath('/admin/restaurants')
  revalidatePath('/admin')
  revalidatePath('/app', 'layout')
}

export async function startTrialAction(
  restaurantId: string,
  _prev: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  const gate = await adminFor('manage_subscription')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: 'Restaurant not found.' }

  const parsed = startTrialFormSchema.safeParse({
    days: form.get('days') ?? '',
    note: form.get('note') ?? '',
  })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }

  const { error } = await createAdminClient().rpc('admin_start_trial', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_days: parsed.data.days,
    p_note: parsed.data.note || undefined,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_start_trial', error), values: formValues(form) }

  revalidateSubscriptionPaths(id)
  return { message: `Started ${parsed.data.days}-day trial.` }
}

export async function assignPlanAction(
  restaurantId: string,
  _prev: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  const gate = await adminFor('manage_subscription')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: 'Restaurant not found.' }

  const startMode = form.get('startMode') === 'after' ? 'after' : 'today'
  const startsOn = String(
    startMode === 'after' ? (form.get('afterStartsOn') ?? form.get('startsOn') ?? '') : (form.get('todayStartsOn') ?? ''),
  )
  const lengthMode = form.get('lengthMode') === 'custom' ? 'custom' : 'months'

  const parsed = assignPlanFormSchema.safeParse({
    plan: form.get('plan') ?? '',
    kind: form.get('kind') ?? 'paid',
    startMode,
    startsOn,
    lengthMode,
    months: lengthMode === 'months' ? form.get('months') : undefined,
    endsOn: lengthMode === 'custom' ? form.get('endsOn') ?? '' : undefined,
    monthlyPriceText: String(form.get('monthlyPrice') ?? ''),
    note: String(form.get('note') ?? ''),
    recordPayment: checkbox(form, 'recordPayment'),
    paymentAmountText: String(form.get('paymentAmount') ?? ''),
    paymentMethod: form.get('paymentMethod') || undefined,
    paymentReference: String(form.get('paymentReference') ?? ''),
    paymentPaidOn: String(form.get('paymentPaidOn') ?? ''),
    paymentNote: String(form.get('paymentNote') ?? ''),
  })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }

  const d = parsed.data
  const priceParsed = parseOptionalTaka(d.monthlyPriceText)
  const monthlyPrice = d.kind === 'paid' && priceParsed.ok && priceParsed.value !== null ? priceParsed.value : undefined

  let paymentJson: Record<string, unknown> | undefined
  if (d.kind === 'paid' && d.recordPayment) {
    const amountParsed = parseOptionalTaka(d.paymentAmountText, 1, 1_000_000_000)
    if (!amountParsed.ok || amountParsed.value === null || !d.paymentMethod) {
      return { error: 'Enter a valid payment amount and method.', values: formValues(form) }
    }
    paymentJson = {
      amount: amountParsed.value,
      method: d.paymentMethod,
      ...(d.paymentReference ? { reference: d.paymentReference } : {}),
      ...(d.paymentPaidOn ? { paidOn: d.paymentPaidOn } : {}),
      ...(d.paymentNote ? { note: d.paymentNote } : {}),
    }
  }

  const { error } = await createAdminClient().rpc('admin_assign_plan', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_plan: d.plan,
    p_kind: d.kind,
    p_starts_on: d.startsOn,
    p_months: d.lengthMode === 'months' ? d.months : undefined,
    p_ends_on: d.lengthMode === 'custom' ? d.endsOn : undefined,
    p_monthly_price: monthlyPrice,
    p_note: d.note || undefined,
    p_payment: paymentJson as never,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_assign_plan', error), values: formValues(form) }

  revalidateSubscriptionPaths(id)
  return { message: `Assigned ${d.plan} (${d.kind}).` }
}

export async function extendSubscriptionAction(
  restaurantId: string,
  _prev: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  const gate = await adminFor('manage_subscription')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: 'Restaurant not found.' }

  const mode = form.get('mode') === 'months' ? 'months' : form.get('mode') === 'date' ? 'date' : 'days'
  const parsed = extendSubscriptionFormSchema.safeParse({
    mode,
    days: mode === 'days' ? form.get('days') : undefined,
    months: mode === 'months' ? form.get('months') : undefined,
    endsOn: mode === 'date' ? String(form.get('endsOn') ?? '') : undefined,
    reason: String(form.get('reason') ?? ''),
  })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }

  const d = parsed.data
  const { data, error } = await createAdminClient().rpc('admin_extend_subscription', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_reason: d.reason,
    p_days: d.mode === 'days' ? d.days : undefined,
    p_months: d.mode === 'months' ? d.months : undefined,
    p_ends_on: d.mode === 'date' ? d.endsOn : undefined,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_extend_subscription', error), values: formValues(form) }

  revalidateSubscriptionPaths(id)
  return { message: `Extended through ${formatIsoDay(String(data))}.` }
}

export async function endSubscriptionAction(
  restaurantId: string,
  _prev: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  const gate = await adminFor('manage_subscription')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: 'Restaurant not found.' }

  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }

  const { error } = await createAdminClient().rpc('admin_end_subscription', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_reason: reason.data,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_end_subscription', error), values: formValues(form) }

  revalidateSubscriptionPaths(id)
  return { message: 'Subscription ended today.' }
}

export async function recordSubscriptionPaymentAction(
  restaurantId: string,
  _prev: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  const gate = await adminFor('manage_subscription')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: 'Restaurant not found.' }

  const parsed = recordPaymentFormSchema.safeParse({
    periodId: String(form.get('periodId') ?? ''),
    amountText: String(form.get('amount') ?? ''),
    method: form.get('method') ?? 'cash',
    reference: String(form.get('reference') ?? ''),
    paidOn: String(form.get('paidOn') ?? ''),
    note: String(form.get('note') ?? ''),
  })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }

  const d = parsed.data
  const amount = parseOptionalTaka(d.amountText, 1, 1_000_000_000)
  if (!amount.ok || amount.value === null) return { error: 'Enter the payment amount in taka.', values: formValues(form) }

  const { error } = await createAdminClient().rpc('admin_record_subscription_payment', {
    p_admin_id: gate.admin.userId,
    p_period_id: d.periodId,
    p_amount: amount.value,
    p_method: d.method,
    p_reference: d.reference || undefined,
    p_paid_on: d.paidOn || undefined,
    p_note: d.note || undefined,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_record_subscription_payment', error), values: formValues(form) }

  revalidateSubscriptionPaths(id)
  return { message: 'Payment recorded.' }
}

export async function correctSubscriptionPaymentAction(
  restaurantId: string,
  paymentId: string,
  _prev: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  const gate = await adminFor('manage_subscription')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  const pId = parseId(paymentId)
  if (!id || !pId) return { error: 'Payment not found.' }

  const parsed = correctPaymentFormSchema.safeParse({
    paymentId: pId,
    amountText: String(form.get('amount') ?? ''),
    method: form.get('method') ?? 'cash',
    reference: String(form.get('reference') ?? ''),
    reason: String(form.get('reason') ?? ''),
  })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }

  const d = parsed.data
  const amount = parseOptionalTaka(d.amountText, 1, 1_000_000_000)
  if (!amount.ok || amount.value === null) return { error: 'Enter the payment amount in taka.', values: formValues(form) }

  const { error } = await createAdminClient().rpc('admin_correct_subscription_payment', {
    p_admin_id: gate.admin.userId,
    p_payment_id: pId,
    p_amount: amount.value,
    p_method: d.method,
    p_reason: d.reason,
    p_reference: d.reference || undefined,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_correct_subscription_payment', error), values: formValues(form) }

  revalidateSubscriptionPaths(id)
  return { message: 'Payment corrected.' }
}
