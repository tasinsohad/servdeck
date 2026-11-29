import { z } from 'zod'
import type { ListModelsReason } from '@/lib/ai/providers/list-models'
import {
  AI_PROVIDER_INFO,
  AI_PROVIDERS,
  isAiProvider,
  resolveProviderSettings,
  type AiProviderId,
  type ProviderSettingsProblem,
} from '@/lib/ai/providers/registry'
import type { TestConnectionReason } from '@/lib/ai/providers/test-connection'
import { reasonSchema } from './forms'
import type { AdminRole } from './permissions'
import type { AiSettings } from './schemas'

// The admin's "AI menu import" settings (Plan 5 Addendum A): the form rules, the words for each refusal, and what
// each admin role may see. The database checks the same rules again (admin_set_ai_settings / admin_set_ai_key).
// The API key itself is never read back: the settings carry only keySaved and its last 4 characters.

const PROBLEM_MESSAGE: Record<ProviderSettingsProblem, string> = {
  unknown_provider: 'Choose a provider.',
  model_required: 'Type the model name. Use a model that reads images.',
  model_invalid: 'Model names use letters, numbers and . _ - : / @ + (up to 120 characters, no spaces).',
  base_url_required: 'A custom provider needs a base URL.',
  invalid: 'Enter a base URL like https://api.example.com/v1, without a query string or a user name.',
  not_https: 'The base URL must start with https://.',
  too_long: 'Keep the base URL under 300 characters.',
}

/** The words for a provider/model/base URL problem. */
export function providerProblemMessage(problem: ProviderSettingsProblem): string {
  return PROBLEM_MESSAGE[problem]
}

/** Why baseUrlProblem() (src/lib/ai/providers/ssrf.ts) refused a base URL at save time. */
export const BASE_URL_REFUSED_MESSAGE: Record<string, string> = {
  private_host: 'That base URL points to a private or local address. Use the provider’s public address.',
  unresolvable: 'That base URL’s server can’t be found. Check the address.',
  not_https: PROBLEM_MESSAGE.not_https,
  invalid: PROBLEM_MESSAGE.invalid,
  redirect: PROBLEM_MESSAGE.invalid,
}

const textField = z
  .unknown()
  .transform((value) => (typeof value === 'string' ? value.trim() : ''))

export type AiSettingsInput = {
  enabled: boolean
  provider: AiProviderId
  /** '' = the provider's default model (Anthropic only). */
  model: string
  /** '' = the provider's default base URL; otherwise normalized (https, no trailing slash). */
  baseUrl: string
  reason: string
}

/** The settings form: provider, model and base URL resolve like the readers resolve them, plus a reason. */
export const aiSettingsFormSchema = z
  .object({
    enabled: z.boolean(),
    provider: z.enum(AI_PROVIDERS, { error: 'Choose a provider.' }),
    model: textField,
    baseUrl: textField,
    reason: reasonSchema,
  })
  .transform((input, ctx): AiSettingsInput => {
    const resolved = resolveProviderSettings(input)
    if (!resolved.ok) {
      ctx.addIssue({ code: 'custom', message: PROBLEM_MESSAGE[resolved.problem] })
      return z.NEVER
    }
    return {
      enabled: input.enabled,
      provider: input.provider,
      model: input.model,
      baseUrl: input.baseUrl ? resolved.settings.baseUrl : '',
      reason: input.reason,
    }
  })

/** 10–500 printable characters without spaces, as admin_set_ai_key checks. */
export const aiKeySchema = z
  .string()
  .trim()
  .min(10, 'The API key must be 10–500 characters with no spaces.')
  .max(500, 'The API key must be 10–500 characters with no spaces.')
  .regex(/^[!-~]+$/, 'The API key must be 10–500 characters with no spaces.')

/** "Test connection" results, in words (never the provider's own text). */
export const TEST_CONNECTION_MESSAGE: Record<TestConnectionReason, string> = {
  wrong_key: 'Wrong key.',
  model_not_found: 'Model not found.',
  unreachable: "Can't reach the server.",
  busy: 'The provider is busy, try again.',
  failed: "Didn't work.",
}
export const CONNECTED_MESSAGE = 'Connected.'
export const FAKE_CONNECTED_MESSAGE = 'Test mode (SERVDECK_FAKE_AI): no request was sent to the provider.'
export const KEY_NEEDED_MESSAGE = 'Enter the API key for this provider.'
export const TEST_COOLDOWN_MESSAGE = 'Wait a few seconds before testing again.'

/** The model list's failures, in words (never the provider's own text). */
export const LIST_MODELS_MESSAGE: Record<ListModelsReason | 'cooldown' | 'empty', string> = {
  wrong_key: 'Wrong key: the provider refused it.',
  unreachable: "Can't reach the provider.",
  busy: 'The provider is busy. Try again in a moment.',
  failed: "Couldn't load the models. Type the model name instead.",
  cooldown: 'Wait a moment, then try again.',
  empty: 'The provider listed no models for this key. Type the model name instead.',
}

/** What the settings page shows. Support admins see only whether a key is saved, never its last 4. */
export function aiSettingsForRole(ai: AiSettings, role: AdminRole): AiSettings {
  return role === 'owner' ? ai : { ...ai, keyLast4: null }
}

export type AiProviderOption = {
  id: AiProviderId
  label: string
  defaultBaseUrl: string | null
  defaultModel: string | null
  modelPlaceholder: string
}

/** The provider list for the (client) settings form, so it never imports src/lib/ai itself. */
export function aiProviderOptions(): AiProviderOption[] {
  return AI_PROVIDERS.map((id) => ({ id, ...pick(AI_PROVIDER_INFO[id]) }))
}

function pick(info: (typeof AI_PROVIDER_INFO)[AiProviderId]) {
  return {
    label: info.label,
    defaultBaseUrl: info.defaultBaseUrl,
    defaultModel: info.defaultModel,
    modelPlaceholder: info.modelPlaceholder,
  }
}

/** "Anthropic"; an unknown stored value is shown as it is. */
export function aiProviderLabel(provider: string): string {
  return isAiProvider(provider) ? AI_PROVIDER_INFO[provider].label : provider
}
