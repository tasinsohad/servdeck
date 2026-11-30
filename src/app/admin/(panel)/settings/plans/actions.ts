'use server'

import { revalidatePath } from 'next/cache'
import { adminFor, requestIp } from '@/lib/admin/auth'
import { adminRpcFailure } from '@/lib/admin/errors'
import { checkbox, limitFields } from '@/lib/admin/forms'
import { parseOptionalTaka, planPresetFormSchema, subscriptionSettingsFormSchema } from '@/lib/admin/subscription-forms'
import { createAdminClient } from '@/lib/supabase/admin'
import { firstIssue, formValues } from '@/lib/forms'
import type { AdminFormState } from '../../admin-action-form'

export async function updatePlanPreset(plan: string, _prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('set_plans')
  if (!gate.ok) return { error: gate.error }

  const rawPrice = form.get('monthlyPrice')
  const monthlyPriceText = typeof rawPrice === 'string' ? rawPrice : ''

  const parsed = planPresetFormSchema.safeParse({
    plan,
    monthlyPriceText,
    ...limitFields(form),
    qrBrandingRemovable: checkbox(form, 'qrBrandingRemovable'),
    reason: form.get('reason') ?? '',
  })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }

  const p = parsed.data
  const priceResult = parseOptionalTaka(p.monthlyPriceText)
  const monthlyPrice = p.plan === 'trial' ? undefined : priceResult.ok && priceResult.value !== null ? priceResult.value : undefined

  const { error } = await createAdminClient().rpc('admin_set_plan_preset', {
    p_admin_id: gate.admin.userId,
    p_plan: p.plan,
    p_max_tables: p.maxTables,
    p_max_staff: p.maxStaff,
    p_max_dishes: p.maxDishes,
    p_storage_mb: p.storageMb,
    p_ai_imports_per_month: p.aiImportsPerMonth,
    p_qr_branding_removable: p.qrBrandingRemovable,
    p_reason: p.reason,
    p_monthly_price: monthlyPrice,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_set_plan_preset', error), values: formValues(form) }

  revalidatePath('/admin/settings/plans')
  revalidatePath('/admin/settings')
  return { message: 'Plan preset saved.' }
}

export async function updateSubscriptionSettings(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('set_plans')
  if (!gate.ok) return { error: gate.error }

  const parsed = subscriptionSettingsFormSchema.safeParse({
    trialDays: form.get('trialDays') ?? '',
    renewPhone: form.get('renewPhone') ?? '',
    renewWhatsapp: form.get('renewWhatsapp') ?? '',
    renewBkash: form.get('renewBkash') ?? '',
    reason: form.get('reason') ?? '',
  })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }

  const s = parsed.data
  const { error } = await createAdminClient().rpc('admin_set_subscription_settings', {
    p_admin_id: gate.admin.userId,
    p_trial_days: s.trialDays,
    p_renew_phone: s.renewPhone,
    p_renew_whatsapp: s.renewWhatsapp,
    p_renew_bkash: s.renewBkash,
    p_reason: s.reason,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_set_subscription_settings', error), values: formValues(form) }

  revalidatePath('/admin/settings/plans')
  revalidatePath('/admin/settings')
  return { message: 'Subscription settings saved.' }
}
