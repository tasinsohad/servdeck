import 'server-only'
import Anthropic from '@anthropic-ai/sdk'
import { createAnthropicClient } from '../menu-extract'
import { providerAdapter, type AiProviderId } from './registry'
import { type FetchLike, guardedFetch, isBlockedUrlError } from './ssrf'

// The admin's "Test connection": one tiny text-only request with the saved settings. The answer is a reason code
// for a short sentence on the settings page, never the provider's own text.

export const TEST_TIMEOUT_MS = 10_000

export type ConnectionSettings = { provider: AiProviderId; model: string; baseUrl: string; apiKey: string }

export type TestConnectionReason = 'wrong_key' | 'model_not_found' | 'unreachable' | 'busy' | 'failed'
export type TestConnectionResult = { ok: true } | { ok: false; reason: TestConnectionReason }

export type TestConnectionDeps = {
  /** Stand-in fetch for tests; the app uses the SSRF-guarded global fetch. */
  fetch?: FetchLike
  /** Stand-in Anthropic client for tests. */
  anthropic?: Anthropic
}

const PING = 'Reply with the word OK.'

function statusReason(status: number): TestConnectionReason {
  if (status === 401 || status === 403) return 'wrong_key'
  if (status === 404) return 'model_not_found'
  if (status === 408 || status === 429 || status >= 500) return 'busy'
  return 'failed'
}

function anthropicReason(error: unknown): TestConnectionReason {
  if (isBlockedUrlError(error)) return 'unreachable'
  if (error instanceof Anthropic.APIConnectionTimeoutError) return 'busy'
  if (error instanceof Anthropic.APIConnectionError) return 'unreachable'
  if (error instanceof Anthropic.APIError && typeof error.status === 'number') return statusReason(error.status)
  if (error instanceof Anthropic.AnthropicError) return 'failed'
  throw error
}

async function testAnthropic(settings: ConnectionSettings, deps: TestConnectionDeps): Promise<TestConnectionResult> {
  const client =
    deps.anthropic ??
    createAnthropicClient({
      apiKey: settings.apiKey,
      baseUrl: settings.baseUrl,
      timeoutMs: TEST_TIMEOUT_MS,
      fetch: guardedFetch(),
    })
  try {
    // Any answer counts (even one cut off at max_tokens): the key, the model and the server all work.
    await client.messages.create({ model: settings.model, max_tokens: 16, messages: [{ role: 'user', content: PING }] })
    return { ok: true }
  } catch (error) {
    const reason = anthropicReason(error)
    console.error('AI connection test failed', reason)
    return { ok: false, reason }
  }
}

async function testOpenAiCompatible(
  settings: ConnectionSettings,
  deps: TestConnectionDeps,
): Promise<TestConnectionResult> {
  const fetchImpl = deps.fetch ?? guardedFetch()
  let response: Response
  try {
    response = await fetchImpl(`${settings.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${settings.apiKey}` },
      // No token cap: some models reject max_tokens, and the answer to this prompt is one word anyway.
      body: JSON.stringify({ model: settings.model, messages: [{ role: 'user', content: PING }] }),
      signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
    })
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    const reason: TestConnectionReason = timedOut ? 'busy' : 'unreachable'
    console.error('AI connection test failed', reason)
    return { ok: false, reason }
  }
  if (!response.ok) {
    const reason = statusReason(response.status)
    console.error('AI connection test failed', reason, response.status)
    return { ok: false, reason }
  }
  return { ok: true }
}

/** Tries the saved provider settings with one tiny request (10 s, no retries, no redirects). */
export function testConnection(settings: ConnectionSettings, deps: TestConnectionDeps = {}): Promise<TestConnectionResult> {
  return providerAdapter(settings.provider) === 'anthropic'
    ? testAnthropic(settings, deps)
    : testOpenAiCompatible(settings, deps)
}
