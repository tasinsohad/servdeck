import 'server-only'
import Anthropic from '@anthropic-ai/sdk'
import { createAnthropicClient } from '../menu-extract'
import { readCappedText } from './openai-compatible'
import { isValidModel, providerAdapter, type AiProviderId } from './registry'
import { type FetchLike, guardedFetch, isBlockedUrlError } from './ssrf'

// The admin's model picker: the models the provider lists for this key. Listing is free (no tokens). The answer is
// the model ids and names only, or a reason code for a short sentence, never the provider's own text.

export const LIST_TIMEOUT_MS = 10_000
/** A model list is well under 1 MB even on OpenRouter; anything bigger is refused unread. */
export const MAX_LIST_BYTES = 2 * 1024 * 1024
/** More than any provider lists today; a longer list is cut here. */
export const MAX_MODELS = 1000

export type ModelOption = { id: string; label: string }

export type ListModelsSettings = { provider: AiProviderId; baseUrl: string; apiKey: string }
export type ListModelsReason = 'wrong_key' | 'unreachable' | 'busy' | 'failed'
export type ListModelsResult = { ok: true; models: ModelOption[] } | { ok: false; reason: ListModelsReason }

export type ListModelsDeps = {
  /** Stand-in fetch for tests; the app uses the SSRF-guarded global fetch. */
  fetch?: FetchLike
  /** Stand-in Anthropic client for tests. */
  anthropic?: Anthropic
}

/**
 * Model ids that are clearly not chat models (embeddings, speech, image or video generation, moderation, ranking).
 * Providers that do not say which models read images (all but Anthropic and OpenRouter) are only filtered by this.
 */
const NOT_CHAT = /(embed|tts|whisper|transcribe|dall-e|gpt-image|imagen|veo|sora|moderation|rerank|-aqa$)/i

function statusReason(status: number): ListModelsReason {
  if (status === 401 || status === 403) return 'wrong_key'
  if (status === 408 || status === 429 || status >= 500) return 'busy'
  return 'failed'
}

/** Unique, valid ids only, at most MAX_MODELS. */
function tidy(models: ModelOption[]): ModelOption[] {
  const seen = new Set<string>()
  const out: ModelOption[] = []
  for (const model of models) {
    if (out.length >= MAX_MODELS) break
    if (!isValidModel(model.id) || seen.has(model.id)) continue
    seen.add(model.id)
    const label = model.label.trim().slice(0, 120)
    out.push({ id: model.id, label: label && label !== model.id ? `${label} (${model.id})` : model.id })
  }
  return out
}

async function listAnthropic(settings: ListModelsSettings, deps: ListModelsDeps): Promise<ListModelsResult> {
  const client =
    deps.anthropic ??
    createAnthropicClient({
      apiKey: settings.apiKey,
      baseUrl: settings.baseUrl,
      timeoutMs: LIST_TIMEOUT_MS,
      fetch: guardedFetch(),
    })
  try {
    const models: ModelOption[] = []
    // Newest first; active and deprecated models (retired ones are left out by default).
    for await (const model of client.models.list({ limit: 1000 })) {
      if (model.capabilities?.image_input?.supported === false) continue
      models.push({ id: model.id, label: model.display_name ?? '' })
      if (models.length >= MAX_MODELS) break
    }
    return { ok: true, models: tidy(models) }
  } catch (error) {
    const reason = anthropicReason(error)
    console.error('AI model list failed', reason)
    return { ok: false, reason }
  }
}

function anthropicReason(error: unknown): ListModelsReason {
  if (isBlockedUrlError(error)) return 'unreachable'
  if (error instanceof Anthropic.APIConnectionTimeoutError) return 'busy'
  if (error instanceof Anthropic.APIConnectionError) return 'unreachable'
  if (error instanceof Anthropic.APIError && typeof error.status === 'number') return statusReason(error.status)
  if (error instanceof Anthropic.AnthropicError) return 'failed'
  throw error
}

type ListedModel = {
  id?: unknown
  name?: unknown
  display_name?: unknown
  /** OpenRouter says what each model takes in. */
  architecture?: { input_modalities?: unknown } | null
}

/** The `data` of a GET /models answer as picker options. Exported for tests. */
export function modelsFromList(provider: AiProviderId, body: unknown): ModelOption[] | null {
  const data = (body as { data?: unknown } | null)?.data
  if (!Array.isArray(data)) return null
  const models: ModelOption[] = []
  for (const entry of data as ListedModel[]) {
    if (!entry || typeof entry.id !== 'string') continue
    // Gemini lists "models/gemini-…"; its chat completions take the bare name.
    const id = provider === 'google' ? entry.id.replace(/^models\//, '') : entry.id
    if (NOT_CHAT.test(id)) continue
    const inputs = entry.architecture?.input_modalities
    if (Array.isArray(inputs) && !inputs.includes('image')) continue
    const label = typeof entry.name === 'string' ? entry.name : typeof entry.display_name === 'string' ? entry.display_name : ''
    models.push({ id, label })
  }
  // OpenRouter lists newest first; the other providers in no useful order.
  if (provider !== 'openrouter') models.sort((a, b) => a.id.localeCompare(b.id))
  return tidy(models)
}

async function listOpenAiCompatible(settings: ListModelsSettings, deps: ListModelsDeps): Promise<ListModelsResult> {
  const fetchImpl = deps.fetch ?? guardedFetch()
  let response: Response
  try {
    response = await fetchImpl(`${settings.baseUrl.replace(/\/+$/, '')}/models`, {
      method: 'GET',
      headers: { authorization: `Bearer ${settings.apiKey}` },
      signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
    })
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    const reason: ListModelsReason = timedOut ? 'busy' : 'unreachable'
    console.error('AI model list failed', reason)
    return { ok: false, reason }
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    const reason = statusReason(response.status)
    console.error('AI model list failed', reason, response.status)
    return { ok: false, reason }
  }
  try {
    const models = modelsFromList(settings.provider, JSON.parse(await readCappedText(response, MAX_LIST_BYTES)))
    if (models) return { ok: true, models }
  } catch {
    // Too big, cut off or not JSON: same answer as an unreadable list.
  }
  console.error('AI model list failed', 'unreadable')
  return { ok: false, reason: 'failed' }
}

/** SERVDECK_FAKE_AI's stand-in list: no request leaves the server in tests and local work. */
export function fakeModels(provider: AiProviderId): ModelOption[] {
  return tidy([
    { id: `${provider === 'openrouter' || provider === 'nvidia' ? 'example-vendor/' : ''}example-vision-model`, label: 'Example vision model' },
    { id: 'example-vision-model-mini', label: 'Example vision model mini' },
  ])
}

/** The models the provider lists for this key (10 s, no retries, no redirects). */
export function listModels(settings: ListModelsSettings, deps: ListModelsDeps = {}): Promise<ListModelsResult> {
  return providerAdapter(settings.provider) === 'anthropic'
    ? listAnthropic(settings, deps)
    : listOpenAiCompatible(settings, deps)
}
