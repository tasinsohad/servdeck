'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { parseSettingsForm } from '@/lib/validation'
import { firstIssue, formValues, type FormState } from '@/lib/forms'
import { fail } from '@/lib/actions'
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
    })
    .eq('id', staff.restaurantId)
  if (error) return { error: fail('update settings', error), values: formValues(form) }

  revalidatePath('/app', 'layout')
  return { message: 'Settings saved' }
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
  if (!uploaded.ok) return { error: fail('upload logo', { message: uploaded.message }) }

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

  revalidatePath('/app', 'layout')
  return { message: 'Logo saved' }
}

export async function removeLogo(): Promise<void> {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const { data: restaurant, error: readError } = await supabase
    .from('restaurants')
    .select('logo_path')
    .eq('id', staff.restaurantId)
    .single()
  if (readError) {
    fail('read restaurant', readError)
    return
  }
  if (!restaurant.logo_path) return

  const { error } = await supabase.from('restaurants').update({ logo_path: null }).eq('id', staff.restaurantId)
  if (error) {
    fail('clear logo', error)
    return
  }
  await removeImage(supabase, restaurant.logo_path)
  revalidatePath('/app', 'layout')
}
