'use server'

import { revalidatePath } from 'next/cache'
import { CUSTOMER_MENU_TAG, STAFF_SETTINGS_TAG, invalidateTag } from '@/lib/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { parseSettingsForm } from '@/lib/validation'
import { parseBillSettingsForm } from '@/lib/bill/schemas'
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
