// The AI providers an owner admin can pick for menu import (Addendum A), as public.ai_settings stores them
// (supabase/migrations/20261201000215_ai_provider_settings.sql). Pure data and checks, no secrets and no network:
// the host check that needs DNS lives in ./ssrf.ts. Model ids are typed by the admin; only Anthropic has a default
// (other vendors' model ids are never hard-coded).

export const AI_PROVIDERS = ['anthropic', 'openai', 'google', 'nvidia', 'openrouter', 'xai', 'custom'] as const
export type AiProviderId = (typeof AI_PROVIDERS)[number]

/** Which adapter talks to a provider. */
export type AiAdapter = 'anthropic' | 'openai-compatible'

type ProviderInfo = {
  label: string
  adapter: AiAdapter
  /** null: the admin must give one (custom). */
  defaultBaseUrl: string | null
  /** null: the admin must type the model. */
  defaultModel: string | null
  /** Placeholder text for the model field (an example, never used as a value). */
  modelPlaceholder: string
}

export const ANTHROPIC_DEFAULT_MODEL = 'claude-opus-5-5'

export const AI_PROVIDER_INFO: Record<AiProviderId, ProviderInfo> = {
  anthropic: {
    label: 'Anthropic',
    adapter: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com',
    defaultModel: ANTHROPIC_DEFAULT_MODEL,
    modelPlaceholder: ANTHROPIC_DEFAULT_MODEL,
  },
  openai: {
    label: 'OpenAI',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: null,
    modelPlaceholder: 'A model that reads images',
  },
  google: {
    label: 'Google Gemini',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: null,
    modelPlaceholder: 'A Gemini model that reads images',
  },
  nvidia: {
    label: 'NVIDIA NIM',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://integrate.api.nvidia.com/v1',
    defaultModel: null,
    modelPlaceholder: 'A vision model, e.g. vendor/model-name',
  },
  openrouter: {
    label: 'OpenRouter',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: null,
    modelPlaceholder: 'A vision model, e.g. vendor/model-name',
  },
  xai: {
    label: 'xAI Grok',
    adapter: 'openai-compatible',
    defaultBaseUrl: 'https://api.x.ai/v1',
    defaultModel: null,
    modelPlaceholder: 'A Grok model that reads images',
  },
  custom: {
    label: 'Custom OpenAI-compatible',
    adapter: 'openai-compatible',
    defaultBaseUrl: null,
    defaultModel: null,
    modelPlaceholder: 'The model name your server expects',
  },
}

export const MAX_MODEL_LENGTH = 120
export const MAX_BASE_URL_LENGTH = 300

export function isAiProvider(value: unknown): value is AiProviderId {
  return typeof value === 'string' && (AI_PROVIDERS as readonly string[]).includes(value)
}

export function providerLabel(provider: AiProviderId): string {
  return AI_PROVIDER_INFO[provider].label
}

export function providerAdapter(provider: AiProviderId): AiAdapter {
  return AI_PROVIDER_INFO[provider].adapter
}

export type BaseUrlProblem = 'invalid' | 'not_https' | 'too_long'

/**
 * A base URL as the adapters use it: https only, no user name or password, no query or fragment, no trailing slash.
 * Whether the host is public is checked separately (./ssrf.ts), because that needs DNS.
 */
export function normalizeBaseUrl(raw: string): { ok: true; url: string } | { ok: false; problem: BaseUrlProblem } {
  const text = raw.trim()
  if (text.length > MAX_BASE_URL_LENGTH) return { ok: false, problem: 'too_long' }
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return { ok: false, problem: 'invalid' }
  }
  if (url.protocol !== 'https:') return { ok: false, problem: 'not_https' }
  if (url.username || url.password || url.search || url.hash || !url.hostname) return { ok: false, problem: 'invalid' }
  return { ok: true, url: url.toString().replace(/\/+$/, '') }
}

const MODEL_PATTERN = /^[A-Za-z0-9][\w.:/@+-]*$/

export function isValidModel(model: string): boolean {
  return model.length >= 1 && model.length <= MAX_MODEL_LENGTH && MODEL_PATTERN.test(model)
}

export type BaseUrlResolveProblem = 'unknown_provider' | 'base_url_required' | BaseUrlProblem

/** The base URL a provider is reached at: the admin's (normalized) or the provider's default. */
export function resolveBaseUrl(
  provider: string,
  baseUrl?: string | null,
): { ok: true; provider: AiProviderId; baseUrl: string } | { ok: false; problem: BaseUrlResolveProblem } {
  if (!isAiProvider(provider)) return { ok: false, problem: 'unknown_provider' }
  const raw = baseUrl?.trim() || AI_PROVIDER_INFO[provider].defaultBaseUrl
  if (!raw) return { ok: false, problem: 'base_url_required' }
  const normalized = normalizeBaseUrl(raw)
  return normalized.ok ? { ok: true, provider, baseUrl: normalized.url } : { ok: false, problem: normalized.problem }
}

export type ProviderSettingsInput = { provider: string; model?: string | null; baseUrl?: string | null }
export type ProviderSettings = { provider: AiProviderId; model: string; baseUrl: string }
export type ProviderSettingsProblem = 'unknown_provider' | 'model_required' | 'model_invalid' | 'base_url_required' | BaseUrlProblem

/**
 * The settings an adapter needs, with defaults filled in: Anthropic's model, every provider's base URL except custom.
 * An empty model or base URL means "use the default".
 */
export function resolveProviderSettings(
  input: ProviderSettingsInput,
): { ok: true; settings: ProviderSettings } | { ok: false; problem: ProviderSettingsProblem } {
  if (!isAiProvider(input.provider)) return { ok: false, problem: 'unknown_provider' }
  const info = AI_PROVIDER_INFO[input.provider]
  const model = input.model?.trim() || info.defaultModel
  if (!model) return { ok: false, problem: 'model_required' }
  if (!isValidModel(model)) return { ok: false, problem: 'model_invalid' }
  const endpoint = resolveBaseUrl(input.provider, input.baseUrl)
  if (!endpoint.ok) return { ok: false, problem: endpoint.problem }
  return { ok: true, settings: { provider: input.provider, model, baseUrl: endpoint.baseUrl } }
}
