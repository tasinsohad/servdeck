import 'server-only'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { AI_PROVIDERS, type AiProviderId, resolveProviderSettings } from './providers/registry'

// The only module that reads ANTHROPIC_API_KEY and SERVDECK_FAKE_AI, and the only caller of ai_runtime_config()
// (service role; returns the decrypted Vault key). Precedence:
//   1. SERVDECK_FAKE_AI=1 outside production → the canned reader (tests and local work; ignored in production, so a
//      stray flag can never fake a restaurant's import).
//   2. The admin panel's settings (ai_settings): off → not set up; on with a saved key → that provider.
//   3. Provider anthropic without a saved key → ANTHROPIC_API_KEY from the environment, if set.
//   4. Otherwise null: "AI import isn't set up yet".
// Never log or return the key outside the server; pages use aiMode().

export type AiConnection = {
  provider: AiProviderId
  model: string
  baseUrl: string
  apiKey: string
  keySource: 'panel' | 'env'
}

export type AiConfig = { mode: 'fake' } | ({ mode: 'live' } & AiConnection)

const runtimeSchema = z.object({
  enabled: z.boolean(),
  provider: z.enum(AI_PROVIDERS),
  model: z.string().nullish(),
  baseUrl: z.string().nullish(),
  key: z.string().nullish(),
})
type RuntimeSettings = z.infer<typeof runtimeSchema>

// ai_runtime_config() comes with 20261201000215_ai_provider_settings.sql; typed here so this module does not depend
// on the generated types being refreshed first.
type RuntimeRpc = (fn: 'ai_runtime_config') => PromiseLike<{ data: unknown; error: { code?: string } | null }>

function fakeRequested(): boolean {
  return process.env.SERVDECK_FAKE_AI === '1' && process.env.NODE_ENV !== 'production'
}

/** The panel's settings with the decrypted key, or null when there are none or they cannot be read. */
async function readRuntimeSettings(): Promise<RuntimeSettings | null> {
  const admin = createAdminClient()
  const rpc = admin.rpc.bind(admin) as unknown as RuntimeRpc
  const { data, error } = await rpc('ai_runtime_config')
  if (error) {
    console.error('ai settings unavailable', error.code)
    return null
  }
  if (data == null) return null
  const parsed = runtimeSchema.safeParse(data)
  if (!parsed.success) {
    console.error('ai settings unreadable')
    return null
  }
  return parsed.data
}

function connectionFrom(settings: RuntimeSettings): AiConnection | null {
  const panelKey = settings.key?.trim() || null
  const envKey = settings.provider === 'anthropic' ? process.env.ANTHROPIC_API_KEY?.trim() || null : null
  const apiKey = panelKey ?? envKey
  if (!apiKey) return null
  const resolved = resolveProviderSettings({ provider: settings.provider, model: settings.model, baseUrl: settings.baseUrl })
  if (!resolved.ok) {
    console.error('ai settings incomplete', resolved.problem)
    return null
  }
  return { ...resolved.settings, apiKey, keySource: panelKey ? 'panel' : 'env' }
}

/**
 * The saved provider connection (panel settings, with the ANTHROPIC_API_KEY fallback for Anthropic), whether or not
 * the platform switch is on — for the admin's "Test connection". null when there is no usable key or setting.
 */
export async function aiConnection(): Promise<AiConnection | null> {
  const settings = await readRuntimeSettings()
  return settings ? connectionFrom(settings) : null
}

/** How menus are read right now, or null when AI import is not set up or switched off. Server only. */
export async function aiConfig(): Promise<AiConfig | null> {
  if (fakeRequested()) return { mode: 'fake' }
  const settings = await readRuntimeSettings()
  if (!settings?.enabled) return null
  const connection = connectionFrom(settings)
  return connection ? { mode: 'live', ...connection } : null
}

/** What a page may know: fake, live or not set up — never the key. */
export async function aiMode(): Promise<AiConfig['mode'] | null> {
  return (await aiConfig())?.mode ?? null
}
