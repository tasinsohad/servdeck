'use server'

import { revalidatePath } from 'next/cache'
import { AI_SETTINGS_TAG, PUBLIC_SETTINGS_TAG, invalidateTag } from '@/lib/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { aiFaked, savedKeyFor } from '@/lib/ai/config'
import { fakeModels, listModels, type ModelOption } from '@/lib/ai/providers/list-models'
import { resolveBaseUrl, resolveProviderSettings, type AiProviderId } from '@/lib/ai/providers/registry'
import { baseUrlProblem } from '@/lib/ai/providers/ssrf'
import { testConnection } from '@/lib/ai/providers/test-connection'
import {
  aiKeySchema,
  aiSettingsFormSchema,
  BASE_URL_REFUSED_MESSAGE,
  CONNECTED_MESSAGE,
  FAKE_CONNECTED_MESSAGE,
  KEY_NEEDED_MESSAGE,
  LIST_MODELS_MESSAGE,
  providerProblemMessage,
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

/** The typed API key: '' when the field was left empty (keep the saved key). */
function typedKey(form: FormData): string {
  const value = form.get('apiKey')
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Owner admins: the whole "AI menu import" form in one save — the switch, provider, model, base URL and, when one was
 * typed, a new API key (kept encrypted in Vault; never sent back or logged). The settings are saved first, so the key
 * is bound to the provider and host just saved. Nothing goes back to the form: it keeps what the admin typed.
 */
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
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  const s = parsed.data
  const rawKey = typedKey(form)
  const key = rawKey ? aiKeySchema.safeParse(rawKey) : null
  if (key && !key.success) return { error: firstIssue(key.error) }
  if (s.baseUrl) {
    // In production: refuse hosts that resolve to private, loopback, link-local or metadata addresses (SSRF).
    const problem = await baseUrlProblem(s.baseUrl)
    if (problem) return { error: BASE_URL_REFUSED_MESSAGE[problem] }
  }
  const admin = createAdminClient()
  const ip = await requestIp()
  const { error } = await admin.rpc('admin_set_ai_settings', {
    p_admin_id: gate.admin.userId,
    p_enabled: s.enabled,
    p_provider: s.provider,
    p_model: s.model,
    p_base_url: s.baseUrl,
    p_reason: s.reason,
    p_ip: ip,
  })
  if (error) return { error: adminRpcFailure('admin_set_ai_settings', error) }
  if (!key) {
    aiSettingsChanged()
    return { message: 'AI settings saved.' }
  }
  const saved = await admin.rpc('admin_set_ai_key', {
    p_admin_id: gate.admin.userId,
    p_key: key.data,
    p_reason: s.reason,
    p_ip: ip,
  })
  aiSettingsChanged()
  if (saved.error) return { error: `AI settings saved, but not the key. ${adminRpcFailure('admin_set_ai_key', saved.error)}` }
  return { message: 'AI settings and key saved.' }
}

/** Owner admins: remove the saved API key. */
export async function removeAiKey(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('update_settings')
  if (!gate.ok) return { error: gate.error }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error) }
  const { error } = await createAdminClient().rpc('admin_clear_ai_key', {
    p_admin_id: gate.admin.userId,
    p_reason: reason.data,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_clear_ai_key', error) }
  aiSettingsChanged()
  return { message: 'Key removed.' }
}

type Endpoint =
  | { ok: true; provider: AiProviderId; baseUrl: string; apiKey: string }
  | { ok: false; error: string; needsKey?: boolean }

/**
 * The provider, base URL and key for settings still being edited: the typed key, else the key saved for this same
 * provider and host (savedKeyFor never hands out a key saved for another one). The host is checked against SSRF.
 */
async function endpointFor(provider: unknown, baseUrl: unknown, apiKey: unknown): Promise<Endpoint> {
  const resolved = resolveBaseUrl(typeof provider === 'string' ? provider : '', typeof baseUrl === 'string' ? baseUrl : '')
  if (!resolved.ok) return { ok: false, error: providerProblemMessage(resolved.problem) }
  const problem = await baseUrlProblem(resolved.baseUrl)
  if (problem) return { ok: false, error: BASE_URL_REFUSED_MESSAGE[problem] }
  const typed = typeof apiKey === 'string' ? apiKey.trim() : ''
  if (typed) {
    const key = aiKeySchema.safeParse(typed)
    if (!key.success) return { ok: false, error: firstIssue(key.error) }
    return { ok: true, provider: resolved.provider, baseUrl: resolved.baseUrl, apiKey: key.data }
  }
  const saved = await savedKeyFor(resolved.provider, resolved.baseUrl)
  if (!saved) return { ok: false, error: KEY_NEEDED_MESSAGE, needsKey: true }
  return { ok: true, provider: resolved.provider, baseUrl: resolved.baseUrl, apiKey: saved }
}

const testCooldown = createCooldown(10_000)

/**
 * Owner admins: one tiny request with the form's provider, model and base URL, and the typed key or the saved one
 * (whether or not the settings are saved yet or the switch is on). Answers "Connected." or a short reason, never the
 * provider's text. One test per admin every 10 seconds.
 */
export async function testAiConnection(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('update_settings')
  if (!gate.ok) return { error: gate.error }
  const settings = resolveProviderSettings({
    provider: String(form.get('provider') ?? ''),
    model: String(form.get('model') ?? ''),
    baseUrl: String(form.get('baseUrl') ?? ''),
  })
  if (!settings.ok) return { error: providerProblemMessage(settings.problem) }
  const endpoint = await endpointFor(settings.settings.provider, settings.settings.baseUrl, form.get('apiKey'))
  if (!endpoint.ok) return { error: endpoint.error }
  if (aiFaked()) return { message: FAKE_CONNECTED_MESSAGE }
  if (!testCooldown.take(gate.admin.userId)) return { error: TEST_COOLDOWN_MESSAGE }
  const { provider, baseUrl, apiKey } = endpoint
  try {
    const result = await testConnection({ provider, model: settings.settings.model, baseUrl, apiKey })
    return result.ok ? { message: CONNECTED_MESSAGE } : { error: TEST_CONNECTION_MESSAGE[result.reason] }
  } catch (error) {
    // Only the error's class name: its text could quote the request.
    console.error('AI connection test crashed', error instanceof Error ? error.name : typeof error)
    return { error: TEST_CONNECTION_MESSAGE.failed }
  }
}

/** The AI form's buttons: Save, Test connection and Remove key share its fields. */
export async function aiSettingsAction(prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const intent = form.get('intent')
  if (intent === 'test') return testAiConnection(prev, form)
  if (intent === 'remove_key') return removeAiKey(prev, form)
  return saveAiSettings(prev, form)
}

export type AiModelsResult = { ok: true; models: ModelOption[] } | { ok: false; error: string; needsKey: boolean }

const listCooldown = createCooldown(500)

/**
 * Owner admins: the models the chosen provider lists for the typed key (or the key saved for that provider and
 * host), for the model picker. Listing uses no tokens. The answer is model ids and names, or a short reason.
 * Takes FormData (provider, baseUrl, apiKey), not a plain object: the dev server logs a server function's plain
 * arguments, and the key must never reach a log.
 */
export async function loadAiModels(form: FormData): Promise<AiModelsResult> {
  const gate = await adminFor('update_settings')
  if (!gate.ok) return { ok: false, error: gate.error, needsKey: false }
  const get = (name: string) => (form instanceof FormData ? form.get(name) : null)
  const endpoint = await endpointFor(get('provider'), get('baseUrl'), get('apiKey'))
  if (!endpoint.ok) return { ok: false, error: endpoint.error, needsKey: endpoint.needsKey === true }
  if (aiFaked()) return { ok: true, models: fakeModels(endpoint.provider) }
  if (!listCooldown.take(gate.admin.userId)) return { ok: false, error: LIST_MODELS_MESSAGE.cooldown, needsKey: false }
  try {
    const result = await listModels({ provider: endpoint.provider, baseUrl: endpoint.baseUrl, apiKey: endpoint.apiKey })
    if (!result.ok) return { ok: false, error: LIST_MODELS_MESSAGE[result.reason], needsKey: false }
    return result.models.length ? result : { ok: false, error: LIST_MODELS_MESSAGE.empty, needsKey: false }
  } catch (error) {
    console.error('AI model list crashed', error instanceof Error ? error.name : typeof error)
    return { ok: false, error: LIST_MODELS_MESSAGE.failed, needsKey: false }
  }
}
