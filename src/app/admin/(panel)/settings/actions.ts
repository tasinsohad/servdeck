'use server'

import { revalidatePath } from 'next/cache'
import { PUBLIC_SETTINGS_TAG, invalidateTag } from '@/lib/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { adminFor, requestIp } from '@/lib/admin/auth'
import { recordAdminAction } from '@/lib/admin/audit'
import { adminRpcFailure } from '@/lib/admin/errors'
import { checkbox, limitFields, reasonSchema, settingsFormSchema } from '@/lib/admin/forms'
import { orphanListSchema } from '@/lib/admin/schemas'
import { removeStorageObjects } from '@/lib/admin/storage'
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
  invalidateTag(PUBLIC_SETTINGS_TAG)
  revalidatePath('/admin/settings')
  revalidatePath('/signup')
  revalidatePath('/login')
  return { message: 'Settings saved.' }
}

/** Owner admins: remove menu-images files older than a day that no dish or logo uses (up to 1000 per run). */
export async function sweepOrphanFiles(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('sweep_storage')
  if (!gate.ok) return { error: gate.error }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const admin = createAdminClient()
  const { data, error } = await admin.rpc('admin_orphan_objects', { p_admin_id: gate.admin.userId })
  if (error) return { error: adminRpcFailure('admin_orphan_objects', error) }
  const paths = orphanListSchema.parse(data)
  if (paths.length === 0) return { message: 'No orphan files found.' }
  const result = await removeStorageObjects(admin, paths)
  const auditError = await recordAdminAction(
    gate.admin.userId,
    'storage_swept',
    { reason: reason.data, after: { found: paths.length, removed: result.removed } },
    await requestIp(),
  )
  if (!result.ok) return { error: `Removed ${result.removed} of ${paths.length} files, then storage refused. Run it again.` }
  if (auditError) return { error: `Removed ${result.removed} files, but the audit entry failed: ${auditError}` }
  const more = paths.length === 1000 ? ' There may be more: run it again.' : ''
  return { message: `Removed ${result.removed} orphan file${result.removed === 1 ? '' : 's'}.${more}` }
}
