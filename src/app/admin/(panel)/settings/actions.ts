'use server'

import { revalidatePath } from 'next/cache'
import { AI_SETTINGS_TAG, PUBLIC_SETTINGS_TAG, invalidateTag } from '@/lib/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { aiConnection } from '@/lib/ai/config'
import { baseUrlProblem } from '@/lib/ai/providers/ssrf'
import { testConnection } from '@/lib/ai/providers/test-connection'
import {
  aiKeySchema,
  aiSettingsFormSchema,
  BASE_URL_REFUSED_MESSAGE,
  CONNECTED_MESSAGE,
  NOT_SET_UP_MESSAGE,
  TEST_CONNECTION_MESSAGE,
  TEST_COOLDOWN_MESSAGE,
} from '@/lib/admin/ai-settings'
import { adminFor, requestIp } from '@/lib/admin/auth'
import { createCooldown } from '@/lib/admin/cooldown'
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

/** After any AI settings change: the settings page, the overview's AI stat and anything caching the AI switch. */
function aiSettingsChanged() {
  invalidateTag(AI_SETTINGS_TAG)
  revalidatePath('/admin/settings')
  revalidatePath('/admin')
}

/** Only the reason goes back to a failed key form: never the key. */
function reasonOnly(form: FormData) {
  const reason = form.get('reason')
  return { reason: typeof reason === 'string' ? reason : '' }
}

/** Owner admins: the platform AI import switch, provider, model and base URL. */
export async function saveAiSettings(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('update_settings')
  if (!gate.ok) return { error: gate.error }
  const parsed = aiSettingsFormSchema.safeParse({
    enabled: checkbox(form, 'enabled'),
    provider: form.get('provider'),
    model: form.get('model'),
    baseUrl: form.get('baseUrl'),
    reason: form.get('reason') ?? '',
  })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const s = parsed.data
  if (s.baseUrl) {
    // In production: refuse hosts that resolve to private, loopback, link-local or metadata addresses (SSRF).
    const problem = await baseUrlProblem(s.baseUrl)
    if (problem) return { error: BASE_URL_REFUSED_MESSAGE[problem], values: formValues(form) }
  }
  const { error } = await createAdminClient().rpc('admin_set_ai_settings', {
    p_admin_id: gate.admin.userId,
    p_enabled: s.enabled,
    p_provider: s.provider,
    p_model: s.model,
    p_base_url: s.baseUrl,
    p_reason: s.reason,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_set_ai_settings', error), values: formValues(form) }
  aiSettingsChanged()
  return { message: 'AI settings saved.' }
}

/** Owner admins: save or replace the provider's API key (kept encrypted in Vault; never sent back or logged). */
export async function saveAiKey(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('update_settings')
  if (!gate.ok) return { error: gate.error }
  const key = aiKeySchema.safeParse(typeof form.get('apiKey') === 'string' ? form.get('apiKey') : '')
  if (!key.success) return { error: firstIssue(key.error), values: reasonOnly(form) }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: reasonOnly(form) }
  const { error } = await createAdminClient().rpc('admin_set_ai_key', {
    p_admin_id: gate.admin.userId,
    p_key: key.data,
    p_reason: reason.data,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_set_ai_key', error), values: reasonOnly(form) }
  aiSettingsChanged()
  return { message: 'Key saved.' }
}

/** Owner admins: remove the saved API key. */
export async function removeAiKey(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('update_settings')
  if (!gate.ok) return { error: gate.error }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: reasonOnly(form) }
  const { error } = await createAdminClient().rpc('admin_clear_ai_key', {
    p_admin_id: gate.admin.userId,
    p_reason: reason.data,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_clear_ai_key', error), values: reasonOnly(form) }
  aiSettingsChanged()
  return { message: 'Key removed.' }
}

const testCooldown = createCooldown(10_000)

/**
 * Owner admins: one tiny request to the saved provider with the saved key (whether or not the switch is on).
 * Answers "Connected." or a short reason, never the provider's text. One test per admin every 10 seconds.
 */
export async function testAiConnection(): Promise<AdminFormState> {
  const gate = await adminFor('update_settings')
  if (!gate.ok) return { error: gate.error }
  if (!testCooldown.take(gate.admin.userId)) return { error: TEST_COOLDOWN_MESSAGE }
  const connection = await aiConnection()
  if (!connection) return { error: NOT_SET_UP_MESSAGE }
  try {
    const result = await testConnection(connection)
    return result.ok ? { message: CONNECTED_MESSAGE } : { error: TEST_CONNECTION_MESSAGE[result.reason] }
  } catch (error) {
    // Only the error's class name: its text could quote the request.
    console.error('AI connection test crashed', error instanceof Error ? error.name : typeof error)
    return { error: TEST_CONNECTION_MESSAGE.failed }
  }
}
