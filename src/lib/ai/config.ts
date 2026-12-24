import 'server-only'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { canReadMenus } from './menu-reader-function'
import {
  AI_PROVIDER_INFO,
  AI_PROVIDERS,
  type AiProviderId,
  resolveBaseUrl,
  resolveProviderSettings,
} from './providers/registry'

// The only module that reads ANTHROPIC_API_KEY and SERVDECK_FAKE_AI, and the only caller of ai_runtime_config()
// (service role; returns the decrypted Vault key) and ai_import_ready() (the same without the key). Precedence:
//   1. SERVDECK_FAKE_AI=1 outside production → the canned reader (tests and local work; ignored in production, so a
//      stray flag can never fake a restaurant's import).
//   2. The admin panel's settings (ai_settings): off → not set up; on with a key saved for this provider and host →
//      that provider. A key saved for another provider or host is never used (the database does not even hand it
//      out: keyMismatch), so changing the provider never sends the old provider's key somewhere else.
//   3. Provider anthropic on Anthropic's own host without a usable saved key → ANTHROPIC_API_KEY, if set.
//   4. Otherwise null: "AI import isn't set up yet".
// Never log or return the key outside the server; pages use aiMode(), which never decrypts it.

export type AiConnection = {
  provider: AiProviderId
  model: string
  baseUrl: string
  apiKey: string
  keySource: 'panel' | 'env'
}

export type AiConfig = { mode: 'fake' } | ({ mode: 'live' } & AiConnection)

const settingsSchema = z.object({
  enabled: z.boolean(),
  provider: z.enum(AI_PROVIDERS),
  model: z.string().nullish(),
  baseUrl: z.string().nullish(),
})

/** ai_runtime_config() (20261201000230_menu_import_review_fixes.sql). */
const runtimeSchema = settingsSchema.extend({
  key: z.string().nullish(),
  /** The provider the saved key was saved for. */
  keyProvider: z.string().nullish(),
  /** A key is saved, but for another provider or host (then `key` is null). */
  keyMismatch: z.boolean().optional(),
})
type RuntimeSettings = z.infer<typeof runtimeSchema>

/** ai_import_ready(): the settings and whether a usable key is saved, never the key. */
const readySchema = settingsSchema.extend({ keyReady: z.boolean() })

type ConfigRpc = (fn: 'ai_runtime_config' | 'ai_import_ready') => PromiseLike<{ data: unknown; error: { code?: string } | null }>

function fakeRequested(): boolean {
  return process.env.SERVDECK_FAKE_AI === '1' && process.env.NODE_ENV !== 'production'
}

/** SERVDECK_FAKE_AI=1 outside production: nothing may call a real provider (the admin's model list is canned too). */
export function aiFaked(): boolean {
  return fakeRequested()
}

/** One of the two settings reads, checked; null when there are none or they cannot be read. */
async function readSettings<T>(fn: 'ai_runtime_config' | 'ai_import_ready', schema: z.ZodType<T>): Promise<T | null> {
  const admin = createAdminClient()
  const rpc = admin.rpc.bind(admin) as unknown as ConfigRpc
  const { data, error } = await rpc(fn)
  if (error) {
    console.error('ai settings unavailable', error.code)
    return null
  }
  if (data == null) return null
  const parsed = schema.safeParse(data)
  if (!parsed.success) {
    console.error('ai settings unreadable')
    return null
  }
  return parsed.data
}

/** The panel's settings with the decrypted key (null for a key saved for another provider or host). */
function readRuntimeSettings(): Promise<RuntimeSettings | null> {
  return readSettings('ai_runtime_config', runtimeSchema)
}

const ANTHROPIC_HOST = new URL(AI_PROVIDER_INFO.anthropic.defaultBaseUrl ?? 'https://api.anthropic.com').host

/** ANTHROPIC_API_KEY, only ever for provider anthropic talking to Anthropic's own host. */
function envKeyFor(provider: AiProviderId, baseUrl: string): string | null {
  if (provider !== 'anthropic' || new URL(baseUrl).host !== ANTHROPIC_HOST) return null
  return process.env.ANTHROPIC_API_KEY?.trim() || null
}

/** The saved key, unless it was saved for another provider or host (the database already withholds it then). */
function panelKeyOf(settings: RuntimeSettings): string | null {
  if (settings.keyMismatch) return null
  if (settings.keyProvider && settings.keyProvider !== settings.provider) return null
  return settings.key?.trim() || null
}

function resolved(settings: z.infer<typeof settingsSchema>) {
  const result = resolveProviderSettings({ provider: settings.provider, model: settings.model, baseUrl: settings.baseUrl })
  if (!result.ok) console.error('ai settings incomplete', result.problem)
  return result.ok ? result.settings : null
}

function connectionFrom(settings: RuntimeSettings): AiConnection | null {
  const provider = resolved(settings)
  if (!provider) return null
  const panelKey = panelKeyOf(settings)
  const apiKey = panelKey ?? envKeyFor(provider.provider, provider.baseUrl)
  if (!apiKey) return null
  return { ...provider, apiKey, keySource: panelKey ? 'panel' : 'env' }
}

/**
 * The saved provider connection (panel settings, with the ANTHROPIC_API_KEY fallback for Anthropic), whether or not
 * the platform switch is on — for the admin's "Test connection". null when there is no usable key or setting.
 */
export async function aiConnection(): Promise<AiConnection | null> {
  const settings = await readRuntimeSettings()
  return settings ? connectionFrom(settings) : null
}

/**
 * The key to use with provider settings the admin is still editing (the model list and Test connection): the saved
 * key only when it was saved for this same provider and host, else ANTHROPIC_API_KEY for Anthropic's own host. A key
 * saved for another provider or host is never handed out, exactly as for imports.
 */
export async function savedKeyFor(provider: AiProviderId, baseUrl: string): Promise<string | null> {
  const settings = await readRuntimeSettings()
  if (settings && settings.provider === provider) {
    const saved = resolveBaseUrl(settings.provider, settings.baseUrl)
    const key = panelKeyOf(settings)
    if (key && saved.ok && new URL(saved.baseUrl).host === new URL(baseUrl).host) return key
  }
  return envKeyFor(provider, baseUrl)
}

/** How menus are read right now, or null when AI import is not set up or switched off. Server only. */
export async function aiConfig(): Promise<AiConfig | null> {
  if (fakeRequested()) return { mode: 'fake' }
  const settings = await readRuntimeSettings()
  if (!settings?.enabled) return null
  const connection = connectionFrom(settings)
  return connection ? { mode: 'live', ...connection } : null
}

/**
 * What a page may know: fake, live or not set up — never the key. Reads ai_import_ready(), which does not decrypt the
 * key (only menuReader() and Test connection do), so upload checks and page loads never touch Vault.
 */
export async function aiMode(): Promise<AiConfig['mode'] | null> {
  if (fakeRequested()) return 'fake'
  if (!canReadMenus()) return null
  const ready = await readSettings('ai_import_ready', readySchema)
  if (!ready?.enabled) return null
  const provider = resolved(ready)
  if (!provider) return null
  return ready.keyReady || envKeyFor(provider.provider, provider.baseUrl) ? 'live' : null
}
