'use server'

import { revalidatePath } from 'next/cache'
import { CUSTOMER_MENU_TAG, STAFF_TABLES_TAG, invalidateTag } from '@/lib/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { nextTableLabels, MAX_TABLES_PER_BATCH } from '@/lib/tables'
import { newQrCode } from '@/lib/codes'
import { tableLabelSchema } from '@/lib/validation'
import { firstIssue, type FormState } from '@/lib/forms'
import { fail, parseId } from '@/lib/actions'
import { limitMessage } from '@/lib/limits'

export async function addTables(_prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()

  const { data: existing, error: readError } = await supabase
    .from('tables')
    .select('label')
    .eq('restaurant_id', staff.restaurantId)
  if (readError) return { error: fail('read tables', readError) }

  let labels: string[]
  try {
    labels = nextTableLabels(existing.map((t) => t.label), Number(form.get('count')))
  } catch {
    return { error: `Enter a number from 1 to ${MAX_TABLES_PER_BATCH}` }
  }

  const { error } = await supabase
    .from('tables')
    .insert(labels.map((label) => ({ restaurant_id: staff.restaurantId, label })))
  if (error) return { error: limitMessage(error) ?? fail('insert tables', error) }

  invalidateTag(STAFF_TABLES_TAG)
  revalidatePath('/app/tables')
  return { message: `Added ${labels.length} table${labels.length === 1 ? '' : 's'}` }
}

export async function renameTable(tableId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(tableId)
  if (!id) return { error: 'Table not found' }
  const parsed = tableLabelSchema.safeParse(form.get('label') ?? '')
  if (!parsed.success) return { error: firstIssue(parsed.error) }

  const supabase = await createClient()
  const { error } = await supabase
    .from('tables')
    .update({ label: parsed.data })
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
  if (error) {
    return { error: error.code === '23505' ? 'Another table already uses that label' : fail('rename table', error) }
  }

  invalidateTag(CUSTOMER_MENU_TAG, STAFF_TABLES_TAG)
  revalidatePath('/app/tables')
  return {}
}

// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function setTableActive(tableId: string, active: boolean, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(tableId)
  if (!id || typeof active !== 'boolean') return { error: 'Table not found' }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tables')
    .update({ active })
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .select('id')
  if (error) return { error: limitMessage(error) ?? fail('set table active', error) }
  if (data.length === 0) return { error: 'Table not found' }
  invalidateTag(CUSTOMER_MENU_TAG, STAFF_TABLES_TAG)
  revalidatePath('/app/tables')
  return {}
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function regenerateQrCode(tableId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(tableId)
  if (!id) return { error: 'Table not found' }
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('tables')
    .update({ qr_code: newQrCode() })
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .select('label')
  if (error) return { error: fail('regenerate QR code', error) }
  if (data.length === 0) return { error: 'Table not found' }
  invalidateTag(CUSTOMER_MENU_TAG, STAFF_TABLES_TAG)
  revalidatePath('/app/tables')
  return { message: `New code made for ${data[0].label}. Print its new QR card: the old one no longer works.` }
}

/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function regenerateTakeawayQr(_prev: FormState, _form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('restaurants')
    .update({ takeaway_qr_code: newQrCode() })
    .eq('id', staff.restaurantId)
    .select('id')
  if (error) return { error: fail('regenerate takeaway QR code', error) }
  if (data.length === 0) return { error: fail('regenerate takeaway QR code', { message: 'no row updated' }) }
  // The old code's cached counter menu goes too.
  invalidateTag(CUSTOMER_MENU_TAG, STAFF_TABLES_TAG)
  revalidatePath('/app/tables')
  return { message: 'New takeaway code made. Print the new Takeaway QR card: the old one no longer works.' }
}
