'use server'

import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { adminFor, requestIp } from '@/lib/admin/auth'
import { adminRpcFailure } from '@/lib/admin/errors'
import { checkbox, limitFields, settingsFormSchema } from '@/lib/admin/forms'
import { firstIssue, formValues } from '@/lib/forms'
import type { AdminFormState } from '../admin-action-form'

/** Owner admins: the sign-ups switch, the staff banner and the Free-plan defaults for new restaurants. */
export async function updatePlatformSettings(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('update_settings')
  if (!gate.ok) return { error: gate.error }
  const parsed = settingsFormSchema.safeParse({
    signupsOpen: checkbox(form, 'signupsOpen'),
    bannerEnabled: checkbox(form, 'bannerEnabled'),
    bannerTextEn: form.get('bannerTextEn') ?? '',
    ...limitFields(form),
    reason: form.get('reason') ?? '',
  })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const s = parsed.data
  const { error } = await createAdminClient().rpc('admin_update_settings', {
    p_admin_id: gate.admin.userId,
    p_signups_open: s.signupsOpen,
    p_banner_enabled: s.bannerEnabled,
    p_banner_text_en: s.bannerTextEn,
    p_default_max_tables: s.maxTables,
    p_default_max_staff: s.maxStaff,
    p_default_max_dishes: s.maxDishes,
    p_default_storage_mb: s.storageMb,
    p_default_ai_imports_per_month: s.aiImportsPerMonth,
    p_reason: s.reason,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_update_settings', error), values: formValues(form) }
  revalidatePath('/admin/settings')
  revalidatePath('/signup')
  revalidatePath('/login')
  return { message: 'Settings saved.' }
}
