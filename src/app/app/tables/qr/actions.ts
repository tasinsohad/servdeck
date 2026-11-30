'use server'

import { revalidatePath } from 'next/cache'
import { fail } from '@/lib/actions'
import { requireStaff } from '@/lib/auth/staff'
import { firstIssue, type FormState } from '@/lib/forms'
import { QR_STYLE_ERRORS, qrStyleSchema } from '@/lib/qr/style'
import { createClient } from '@/lib/supabase/server'

function saveError(error: { code?: string; message: string }): string {
  if (error.message === 'branding_locked') return QR_STYLE_ERRORS.branding
  if (error.code === '23514') return 'This design is too large to save'
  return fail('save qr style', error)
}

/** Saves the designer's style (the JSON in the form's `style` field). The database re-checks managers and branding. */
export async function saveQrStyle(_prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  let value: unknown
  try {
    value = JSON.parse(String(form.get('style') ?? ''))
  } catch {
    return { error: 'Invalid input' }
  }
  const parsed = qrStyleSchema.safeParse(value)
  if (!parsed.success) return { error: firstIssue(parsed.error) }

  const supabase = await createClient()
  const { error } = await supabase.rpc('save_qr_style', { p_restaurant_id: staff.restaurantId, p_style: parsed.data })
  if (error) return { error: saveError(error) }
  revalidatePath('/app/tables', 'layout')
  return { message: 'QR design saved' }
}

export async function resetQrStyle(): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const { error } = await supabase.rpc('save_qr_style', { p_restaurant_id: staff.restaurantId, p_style: null })
  if (error) return { error: saveError(error) }
  revalidatePath('/app/tables', 'layout')
  return { message: 'QR design reset to the Servdeck default' }
}
