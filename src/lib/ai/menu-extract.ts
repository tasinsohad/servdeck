import 'server-only'
import Anthropic from '@anthropic-ai/sdk'
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod'
import type { ImportErrorCode } from '@/lib/menu-import/status'
import { MENU_SYSTEM_PROMPT, menuInstruction } from './menu-prompt'
import { type ExtractedMenu, extractedMenuSchema } from './menu-schema'
import { AI_PROVIDER_INFO, ANTHROPIC_DEFAULT_MODEL } from './providers/registry'
import { type FetchLike, isBlockedUrlError } from './providers/ssrf'
import type { ExtractionUsage, MenuExtractor, MenuImage } from './types'

// Reads menu photos with Claude (see the claude-api skill: structured outputs with a Zod schema, server-side refusal
// fallback, typed errors). Non-streaming on purpose: a mid-stream fallback keeps the declined partial in a stream,
// while a non-streaming reply leaves it out. messages.create(), not messages.parse(): parse() throws on JSON cut off
// at max_tokens before the stop reason can be read, which would lose the token usage of a reply that was paid for.
// Here the stop reason is checked first and the answer is parsed with the same schema afterwards.

export const MENU_MODEL = ANTHROPIC_DEFAULT_MODEL
/** Thinking counts toward it; 20 000 stays under the SDK's 10-minute estimate for non-streaming requests. */
export const MENU_MAX_TOKENS = 20_000
/**
 * A long menu can take minutes at effort high; one request must finish inside the import page's maxDuration (300 s),
 * so there is no SDK retry (a retry could not finish in time): a transient failure becomes `busy`, which is free.
 */
export const REQUEST_TIMEOUT_MS = 270_000
/**
 * Models that take the server-side refusal fallback (`fallbacks: 'default'`). An admin may set another Claude model,
 * which then runs without it rather than failing every import with a 400.
 */
export const FALLBACK_MODELS: readonly string[] = [
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-sonnet-5-5',
  'claude-fable-5-2',
  'claude-fable-5-1',
]

export type AnthropicClientOptions = {
  apiKey: string
  /** Defaults to Anthropic's own API (never ANTHROPIC_BASE_URL from the environment). */
  baseUrl?: string | null
  timeoutMs?: number
  /** The guarded fetch for an admin-set base URL (./providers/ssrf.ts). */
  fetch?: FetchLike
}

/** An SDK client for one request kind: explicit key and base URL, no retries. */
export function createAnthropicClient(options: AnthropicClientOptions): Anthropic {
  return new Anthropic({
    apiKey: options.apiKey,
    baseURL: options.baseUrl || AI_PROVIDER_INFO.anthropic.defaultBaseUrl,
    timeout: options.timeoutMs ?? REQUEST_TIMEOUT_MS,
    maxRetries: 0,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  })
}

/** What messages.parse() would add to the betas for structured outputs. */
export const STRUCTURED_OUTPUTS_BETA = 'structured-outputs-2025-12-15'
const FALLBACK_BETA = 'server-side-fallback-2026-07-01'

function request(client: Anthropic, model: string, images: MenuImage[]) {
  const fallback = FALLBACK_MODELS.includes(model)
  return client.beta.messages.create({
    model,
    max_tokens: MENU_MAX_TOKENS,
    // Opus 5.5 always thinks adaptively (no `thinking` parameter); effort is the dial and defaults to medium.
    // The format's own parse() is not used by create() (functions are not sent); the answer is parsed below.
    output_config: { effort: 'high', format: betaZodOutputFormat(extractedMenuSchema) },
    // A safety classifier can decline a benign menu: retry on Anthropic's recommended model within the same call.
    betas: fallback ? [FALLBACK_BETA, STRUCTURED_OUTPUTS_BETA] : [STRUCTURED_OUTPUTS_BETA],
    ...(fallback ? { fallbacks: 'default' as const } : {}),
    system: [{ type: 'text', text: MENU_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [
      {
        role: 'user',
        content: [
          ...images.map((image) => ({
            type: 'image' as const,
            source: { type: 'base64' as const, media_type: image.mediaType, data: image.data },
          })),
          { type: 'text' as const, text: menuInstruction(images.length) },
        ],
      },
    ],
  })
}

type Answer = Awaited<ReturnType<typeof request>>

function usageOf(answer: Answer): ExtractionUsage {
  return {
    model: answer.model,
    inputTokens: answer.usage.input_tokens,
    outputTokens: answer.usage.output_tokens,
    cacheReadTokens: answer.usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: answer.usage.cache_creation_input_tokens ?? 0,
  }
}

/** An SDK error → the code stored on the import. Most specific first; the API's own text is never stored or logged. */
function errorCode(error: unknown): ImportErrorCode {
  if (error instanceof Anthropic.RateLimitError) return 'busy'
  // An admin-set base URL the SSRF guard refused (wrapped by the SDK as a connection error).
  if (isBlockedUrlError(error)) {
    console.error('menu reader base URL refused')
    return 'unavailable'
  }
  // 5xx and 529 overloaded, a dropped connection, a timeout: worth another try later.
  if (error instanceof Anthropic.InternalServerError || error instanceof Anthropic.APIConnectionError) return 'busy'
  if (
    error instanceof Anthropic.AuthenticationError ||
    error instanceof Anthropic.PermissionDeniedError ||
    error instanceof Anthropic.NotFoundError
  ) {
    console.error('menu reader unavailable', error.name, error.status, error.requestID)
    return 'unavailable'
  }
  if (error instanceof Anthropic.APIError) {
    console.error('menu reader request refused', error.name, error.status, error.requestID)
    return 'failed'
  }
  // Not an HTTP error: something else the SDK refused (the answer itself is parsed below, not by the SDK).
  if (error instanceof Anthropic.AnthropicError) {
    console.error('menu reader failed', error.name)
    return 'failed'
  }
  throw error
}

/** The answer's first text block, checked with the menu schema; null when it is missing or does not match. */
function parseAnswer(answer: Answer): ExtractedMenu | null {
  const block = answer.content.find((part) => part.type === 'text')
  if (!block || block.type !== 'text') return null
  try {
    const parsed = extractedMenuSchema.safeParse(JSON.parse(block.text))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function createClaudeExtractor(client: Anthropic, model: string = MENU_MODEL): MenuExtractor {
  return async (images) => {
    let answer: Answer
    try {
      answer = await request(client, model, images)
    } catch (error) {
      return { ok: false, error: errorCode(error), usage: null }
    }
    const usage = usageOf(answer)
    // Check the stop reason before reading anything: a refusal here means the whole fallback chain declined. Both
    // keep the usage, so the import counts toward the monthly limit like any other answered request.
    if (answer.stop_reason === 'refusal') return { ok: false, error: 'refused', usage }
    if (answer.stop_reason === 'max_tokens' || answer.stop_reason === 'model_context_window_exceeded') {
      return { ok: false, error: 'too_long', usage }
    }
    const menu = parseAnswer(answer)
    if (!menu) return { ok: false, error: 'failed', usage }
    if (!menu.is_menu) return { ok: false, error: 'not_a_menu', usage }
    return { ok: true, menu, usage }
  }
}
