'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { nextTableLabels, MAX_TABLES_PER_BATCH } from '@/lib/tables'
import { newQrCode } from '@/lib/codes'
import { tableLabelSchema } from '@/lib/validation'
import { firstIssue, type FormState } from '@/lib/forms'

export async function addTables(_prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()

  const { data: existing, error: readError } = await supabase
    .from('tables')
    .select('label')
    .eq('restaurant_id', staff.restaurantId)
  if (readError) return { error: readError.message }

  let labels: string[]
  try {
    labels = nextTableLabels(existing.map((t) => t.label), Number(form.get('count')))
  } catch {
    return { error: `Enter a number from 1 to ${MAX_TABLES_PER_BATCH}` }
  }

  const { error } = await supabase
    .from('tables')
    .insert(labels.map((label) => ({ restaurant_id: staff.restaurantId, label })))
  if (error) return { error: error.message }

  revalidatePath('/app/tables')
  return { message: `Added ${labels.length} table${labels.length === 1 ? '' : 's'}` }
}

export async function renameTable(tableId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  const parsed = tableLabelSchema.safeParse(form.get('label') ?? '')
  if (!parsed.success) return { error: firstIssue(parsed.error) }

  const supabase = await createClient()
  const { error } = await supabase
    .from('tables')
    .update({ label: parsed.data })
    .eq('id', tableId)
    .eq('restaurant_id', staff.restaurantId)
  if (error) {
    return { error: error.code === '23505' ? 'Another table already uses that label' : error.message }
  }

  revalidatePath('/app/tables')
  return {}
}

export async function setTableActive(tableId: string, active: boolean): Promise<void> {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const { error } = await supabase
    .from('tables')
    .update({ active })
    .eq('id', tableId)
    .eq('restaurant_id', staff.restaurantId)
  if (error) throw error
  revalidatePath('/app/tables')
}

export async function regenerateQrCode(tableId: string): Promise<void> {
  const staff = await requireStaff(['manager'])
  const supabase = await createClient()
  const { error } = await supabase
    .from('tables')
    .update({ qr_code: newQrCode() })
    .eq('id', tableId)
    .eq('restaurant_id', staff.restaurantId)
  if (error) throw error
  revalidatePath('/app/tables')
}
