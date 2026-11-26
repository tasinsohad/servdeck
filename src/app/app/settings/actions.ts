'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { parseSettingsForm } from '@/lib/validation'
import { firstIssue, formValues, type FormState } from '@/lib/forms'
import { fail } from '@/lib/actions'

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
