import 'server-only'
import type { ImportErrorCode } from '@/lib/menu-import/status'
import { MENU_JSON_SYSTEM_PROMPT, menuInstruction, menuRepairInstruction } from '../menu-prompt'
import { type ExtractedMenu, extractedMenuSchema } from '../menu-schema'
import type { ExtractionUsage, MenuExtractor, MenuImage } from '../types'
import { type FetchLike, isBlockedUrlError } from './ssrf'

// Menu reading through any OpenAI-compatible chat completions API (OpenAI, Gemini, NVIDIA NIM, OpenRouter, xAI,
// custom). JSON mode only promises *some* JSON object, so the schema is in the system prompt, the answer is checked
// with the same zod schema as Claude's, and one repair request fixes an answer that does not match. The provider's
// own text (errors, answers) is never stored, logged or shown; only the HTTP status is logged.

/** Same budget as the Claude call: one import must finish inside the page's 300 s maxDuration, retries included. */
export const OPENAI_TIMEOUT_MS = 270_000
/** Asked for on the first request; a provider that rejects it gets one retry without it (and without JSON mode). */
export const OPENAI_MAX_TOKENS = 16_000
/** A menu answer is well under 200 KB; anything over 2 MB is refused unread (a broken or hostile server). */
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024

class ResponseTooLargeError extends Error {
  constructor() {
    super('AI response too large')
    this.name = 'ResponseTooLargeError'
  }
}

/** The body as text, refusing more than `maxBytes` (by content-length first, then while reading). */
export async function readCappedText(response: Response, maxBytes: number = MAX_RESPONSE_BYTES): Promise<string> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => {})
    throw new ResponseTooLargeError()
  }
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new ResponseTooLargeError()
    }
    chunks.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}

export type OpenAiCompatibleOptions = {
  baseUrl: string
  apiKey: string
  model: string
  /** The guarded fetch in the app (./ssrf.ts); a stand-in in tests. */
  fetch: FetchLike
  timeoutMs?: number
}

type Usage = { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } }

type Completion = {
  model?: unknown
  usage?: Usage | null
  choices?: Array<{
    finish_reason?: string | null
    message?: { content?: unknown; refusal?: unknown } | null
  }>
}

type Posted = { ok: true; body: Completion } | { ok: false; error: ImportErrorCode; status?: number }

/** HTTP status → stored code: wrong key / no access / unknown model → unavailable; limits, overload → busy. */
export function statusCode(status: number): ImportErrorCode {
  if (status === 401 || status === 403 || status === 404) return 'unavailable'
  if (status === 408 || status === 429 || status >= 500) return 'busy'
  return 'failed'
}

/** Thrown-fetch error → stored code: the SSRF guard → unavailable; timeouts and network failures → busy. */
function thrownCode(error: unknown): ImportErrorCode {
  if (isBlockedUrlError(error)) {
    console.error('menu reader base URL refused')
    return 'unavailable'
  }
  return 'busy'
}

function imagePart(image: MenuImage) {
  return { type: 'image_url', image_url: { url: `data:${image.mediaType};base64,${image.data}` } }
}

/** The text of a chat completion message (a string, or an array of text parts on some providers). */
function messageText(content: unknown): string | null {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    const parts = content
      .map((part) => (part && typeof part === 'object' && 'text' in part && typeof part.text === 'string' ? part.text : ''))
      .join('')
    return parts || null
  }
  return null
}

/** The menu inside an answer: plain JSON, or JSON wrapped in a code fence or a sentence. null when it does not parse. */
export function parseMenuJson(text: string): ExtractedMenu | null {
  const candidates = [text.trim()]
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) candidates.push(fenced[1].trim())
  const first = text.indexOf('{')
  const last = text.lastIndexOf('}')
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1))
  for (const candidate of candidates) {
    try {
      const parsed = extractedMenuSchema.safeParse(JSON.parse(candidate))
      if (parsed.success) return parsed.data
    } catch {
      // try the next candidate
    }
  }
  return null
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0
}

export function createOpenAiCompatibleExtractor(options: OpenAiCompatibleOptions): MenuExtractor {
  const endpoint = `${options.baseUrl.replace(/\/+$/, '')}/chat/completions`

  return async (images) => {
    const deadline = Date.now() + (options.timeoutMs ?? OPENAI_TIMEOUT_MS)
    let usage: ExtractionUsage | null = null

    /** Adds one answered request's tokens; the served model is the last answer's. */
    function record(body: Completion) {
      const cached = count(body.usage?.prompt_tokens_details?.cached_tokens)
      usage = {
        model: typeof body.model === 'string' && body.model ? body.model.slice(0, 120) : options.model,
        // Like Anthropic's input_tokens: prompt tokens not read from the cache.
        inputTokens: (usage?.inputTokens ?? 0) + Math.max(0, count(body.usage?.prompt_tokens) - cached),
        outputTokens: (usage?.outputTokens ?? 0) + count(body.usage?.completion_tokens),
        cacheReadTokens: (usage?.cacheReadTokens ?? 0) + cached,
        cacheWriteTokens: 0,
      }
    }

    async function post(payload: Record<string, unknown>): Promise<Posted> {
      const remaining = deadline - Date.now()
      if (remaining <= 0) return { ok: false, error: 'busy' }
      let response: Response
      try {
        response = await options.fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${options.apiKey}` },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(remaining),
        })
      } catch (error) {
        return { ok: false, error: thrownCode(error) }
      }
      if (!response.ok) {
        console.error('menu reader request refused', response.status)
        return { ok: false, error: statusCode(response.status), status: response.status }
      }
      let body: Completion
      try {
        body = JSON.parse(await readCappedText(response)) as Completion
      } catch (error) {
        // A body cut off by the timeout is busy; one that is too big, or anything else that is not JSON, failed.
        if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
          return { ok: false, error: 'busy' }
        }
        if (error instanceof ResponseTooLargeError) console.error('menu reader answer too large')
        return { ok: false, error: 'failed' }
      }
      if (!body || typeof body !== 'object') return { ok: false, error: 'failed' }
      record(body)
      return { ok: true, body }
    }

    const messages = [
      { role: 'system', content: MENU_JSON_SYSTEM_PROMPT },
      {
        role: 'user',
        content: [...images.map(imagePart), { type: 'text', text: menuInstruction(images.length) }],
      },
    ]
    let jsonMode = true
    let posted = await post({
      model: options.model,
      messages,
      response_format: { type: 'json_object' },
      max_tokens: OPENAI_MAX_TOKENS,
    })
    // Some providers or models reject JSON mode or the token cap: one retry without both.
    if (!posted.ok && (posted.status === 400 || posted.status === 422)) {
      jsonMode = false
      posted = await post({ model: options.model, messages })
    }
    if (!posted.ok) return { ok: false, error: posted.error, usage }

    let answer = readAnswer(posted.body)
    if (!answer.ok) return { ok: false, error: answer.error, usage }

    let menu = parseMenuJson(answer.text)
    if (!menu) {
      const repaired = await post({
        model: options.model,
        messages: [{ role: 'user', content: menuRepairInstruction(answer.text) }],
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      })
      if (!repaired.ok) return { ok: false, error: repaired.error === 'busy' ? 'busy' : 'failed', usage }
      answer = readAnswer(repaired.body)
      if (!answer.ok) return { ok: false, error: answer.error, usage }
      menu = parseMenuJson(answer.text)
      if (!menu) return { ok: false, error: 'failed', usage }
    }
    if (!menu.is_menu) return { ok: false, error: 'not_a_menu', usage }
    return { ok: true, menu, usage }
  }
}

function readAnswer(body: Completion): { ok: true; text: string } | { ok: false; error: ImportErrorCode } {
  const choice = body.choices?.[0]
  if (!choice?.message) return { ok: false, error: 'failed' }
  if (choice.message.refusal || choice.finish_reason === 'content_filter') return { ok: false, error: 'refused' }
  if (choice.finish_reason === 'length') return { ok: false, error: 'too_long' }
  const text = messageText(choice.message.content)
  if (!text) return { ok: false, error: 'failed' }
  return { ok: true, text }
}
