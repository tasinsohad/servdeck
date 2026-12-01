'use server'

import { revalidatePath } from 'next/cache'
import { CUSTOMER_MENU_TAG, STAFF_SETTINGS_TAG, STAFF_TEAM_TAG, invalidateTag } from '@/lib/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { parseSettingsForm } from '@/lib/validation'
import { parseBillSettingsForm, parsePaymentMethodForm } from '@/lib/bill/schemas'
import { parseShiftTimePair } from '@/lib/staff/shift'
import { firstIssue, formValues, type FormState } from '@/lib/forms'
import { fail } from '@/lib/actions'
import { limitMessage, uploadRefusal } from '@/lib/limits'
import { readImage } from '@/lib/images'
import { removeImage, uploadImage } from '@/lib/storage'

export async function updateSettings(_prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const parsed = parseSettingsForm(form)
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const settings = parsed.data

  const supabase = await createClient()
  const { error } = await supabase
    .from('restaurants')
    .update({
      name: settings.name,
      default_wait_minutes: settings.defaultWaitMinutes,
      confirm_first_order: settings.confirmFirstOrder,
      ordering_paused: settings.orderingPaused,
      staff_lang: settings.staffLang,
      auto_lock_idle_minutes: settings.autoLockIdleMinutes,
    })
    .eq('id', staff.restaurantId)
  if (error) return { error: limitMessage(error) ?? fail('update settings', error), values: formValues(form) }

  invalidateTag(CUSTOMER_MENU_TAG, STAFF_SETTINGS_TAG)
  revalidatePath('/app', 'layout')
  return { message: 'Settings saved' }
}

export async function updateBillSettings(_prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const parsed = parseBillSettingsForm(form)
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const bill = parsed.data

  const supabase = await createClient()
  const { error } = await supabase
    .from('restaurants')
    .update({
      vat_enabled: bill.vatEnabled,
      vat_rate_bp: bill.vatRateBp,
      vat_inclusive: bill.vatInclusive,
      service_enabled: bill.serviceEnabled,
      service_rate_bp: bill.serviceRateBp,
      bill_address: bill.address,
      bill_phone: bill.phone,
      bill_bin: bill.bin,
      bill_footer: bill.footer,
    })
    .eq('id', staff.restaurantId)
  if (error) return { error: limitMessage(error) ?? fail('update bill settings', error), values: formValues(form) }

  invalidateTag(STAFF_SETTINGS_TAG)
  revalidatePath('/app', 'layout')
  return { message: 'Bill settings saved' }
}

export async function uploadLogo(_prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const image = await readImage(form.get('logo'))
  if (!image.ok) return { error: image.error }

  const supabase = await createClient()
  const { data: restaurant, error: readError } = await supabase
    .from('restaurants')
    .select('logo_path')
    .eq('id', staff.restaurantId)
    .single()
  if (readError) return { error: fail('read restaurant', readError) }

  const uploaded = await uploadImage(supabase, staff.restaurantId, 'logo', image)
  if (!uploaded.ok) {
    return { error: uploadRefusal(uploaded) ?? fail('upload logo', { message: uploaded.message }) }
  }

  const { data: updated, error } = await supabase
    .from('restaurants')
    .update({ logo_path: uploaded.path })
    .eq('id', staff.restaurantId)
    .select('id')
  if (error || !updated?.length) {
    await removeImage(supabase, uploaded.path)
    return { error: fail('save logo', error ?? { message: 'no row updated' }) }
  }
  if (restaurant.logo_path) await removeImage(supabase, restaurant.logo_path) // replaced: delete the old object

  invalidateTag(CUSTOMER_MENU_TAG, STAFF_SETTINGS_TAG)
  revalidatePath('/app', 'layout')
  return { message: 'Logo saved' }
}

// useActionState passes (prev, formData); both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function removeLogo(_prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const { data: restaurant, error: readError } = await supabase
    .from('restaurants')
    .select('logo_path')
    .eq('id', staff.restaurantId)
    .single()
  if (readError) return { error: fail('read restaurant', readError) }
  if (!restaurant.logo_path) return { message: 'Logo removed' } // already gone (another tab removed it)

  const { error } = await supabase.from('restaurants').update({ logo_path: null }).eq('id', staff.restaurantId)
  if (error) return { error: fail('clear logo', error) }
  await removeImage(supabase, restaurant.logo_path)
  invalidateTag(CUSTOMER_MENU_TAG, STAFF_SETTINGS_TAG)
  revalidatePath('/app', 'layout')
  return { message: 'Logo removed' }
}

/** Saves one payment method (on/off, account number and type, QR path). The database refuses fields that do not fit the method. */
export async function savePaymentMethod(_prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const parsed = parsePaymentMethodForm(form)
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const method = parsed.data

  const supabase = await createClient()
  const { data: before } = await supabase
    .from('restaurant_payment_methods')
    .select('qr_path')
    .eq('restaurant_id', staff.restaurantId)
    .eq('method', method.method)
    .maybeSingle()

  const { error } = await supabase.rpc('save_payment_method', {
    p_restaurant_id: staff.restaurantId,
    p_method: method.method,
    p_enabled: method.enabled,
    p_account_number: method.accountNumber,
    // The function takes null for "no type"; the generated type only knows string.
    p_account_type: method.accountType as string,
    p_qr_path: method.qrPath as string,
  })
  if (error) {
    if (error.message.includes('last_payment_method')) return { error: 'Keep at least one payment method on', values: formValues(form) }
    if (error.message.includes('invalid_payment_method')) return { error: 'Check the payment method details', values: formValues(form) }
    return { error: fail('save payment method', error), values: formValues(form) }
  }
  // The QR was replaced or removed: delete the old object (best effort).
  if (before?.qr_path && before.qr_path !== method.qrPath) await removeImage(supabase, before.qr_path)

  invalidateTag(STAFF_SETTINGS_TAG)
  revalidatePath('/app', 'layout')
  return { message: 'Payment method saved' }
}

/** Uploads one QR image for a payment method to `<restaurant_id>/payments/<uuid>.<ext>`; the row stores the path on Save. */
export async function uploadPaymentQr(form: FormData): Promise<{ path: string } | { error: string }> {
  const staff = await requireStaff(['manager'])
  const image = await readImage(form.get('photo'))
  if (!image.ok) return { error: image.error }
  const supabase = await createClient()
  const uploaded = await uploadImage(supabase, staff.restaurantId, 'payments', image)
  if (!uploaded.ok) {
    return { error: uploadRefusal(uploaded) ?? fail('upload payment QR', { message: uploaded.message }) }
  }
  return { path: uploaded.path }
}

export async function updateDefaultShift(_prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff(['manager'])
  const clearing = form.get('clear') === '1'
  const parsed = clearing
    ? ({ ok: true, start: null, end: null } as const)
    : parseShiftTimePair(form.get('defaultShiftStart'), form.get('defaultShiftEnd'))
  if (!parsed.ok) return { error: parsed.error, values: formValues(form) }

  const supabase = await createClient()
  const { error } = await supabase.rpc('set_restaurant_default_shift', {
    p_start: parsed.start as string,
    p_end: parsed.end as string,
  })
  if (error) return { error: limitMessage(error) ?? fail('update default shift', error), values: formValues(form) }
  invalidateTag(STAFF_SETTINGS_TAG, STAFF_TEAM_TAG)
  revalidatePath('/app', 'layout')
  return { message: parsed.start ? 'Shift schedule saved' : 'Shift schedule cleared' }
}
