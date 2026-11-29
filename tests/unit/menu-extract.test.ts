import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import Anthropic from '@anthropic-ai/sdk'

vi.mock('server-only', () => ({}))

import { FAKE_MENU, createFakeExtractor } from '@/lib/ai/fake-menu'
import { MENU_MAX_TOKENS, MENU_MODEL, createClaudeExtractor } from '@/lib/ai/menu-extract'
import { MENU_SYSTEM_PROMPT } from '@/lib/ai/menu-prompt'
import { BlockedUrlError } from '@/lib/ai/providers/ssrf'
import type { MenuImage } from '@/lib/ai/types'

const IMAGES: MenuImage[] = [
  { data: 'aGVsbG8=', mediaType: 'image/png' },
  { data: 'd29ybGQ=', mediaType: 'image/jpeg' },
]
const USAGE = { input_tokens: 5200, output_tokens: 1800, cache_read_input_tokens: 0, cache_creation_input_tokens: 900 }
const RECORDED = { model: 'claude-opus-5-5', inputTokens: 5200, outputTokens: 1800, cacheReadTokens: 0, cacheWriteTokens: 900 }

/** A text block as Claude sends the structured answer. */
const text = (value: string) => ({ type: 'text', text: value })

/** What client.beta.messages.create() resolves with, trimmed to the fields the reader reads. */
function reply(overrides: Record<string, unknown> = {}) {
  return {
    id: 'msg_test',
    model: 'claude-opus-5-5',
    stop_reason: 'end_turn',
    content: [{ type: 'thinking', thinking: '', signature: 'sig' }, text(JSON.stringify(FAKE_MENU))],
    usage: USAGE,
    ...overrides,
  }
}

/** A stand-in for the SDK client: only client.beta.messages.create is used. No request leaves the test. */
function stubClient(answer: () => unknown) {
  const create = vi.fn<(params: Record<string, unknown>) => Promise<unknown>>(async () => answer())
  return { sdk: { beta: { messages: { create } } } as unknown as Anthropic, parse: create }
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createClaudeExtractor', () => {
  it('asks Claude Opus 5.5 for structured output with the refusal fallback and a cached system prompt', async () => {
    const { sdk, parse } = stubClient(() => reply())
    await createClaudeExtractor(sdk)(IMAGES)
    const params = parse.mock.calls[0][0]
    expect(params).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 20_000,
      betas: ['server-side-fallback-2026-07-01', 'structured-outputs-2025-12-15'],
      fallbacks: 'default',
      output_config: { effort: 'high', format: { type: 'json_schema' } },
      system: [{ type: 'text', text: MENU_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    })
    expect(params).not.toHaveProperty('thinking')
    expect(params).not.toHaveProperty('temperature')
    expect(params.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'aGVsbG8=' } },
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'd29ybGQ=' } },
          { type: 'text', text: 'Read the restaurant menu in these 2 photos (in page order) and return it in the requested format.' },
        ],
      },
    ])
    expect([MENU_MODEL, MENU_MAX_TOKENS]).toEqual(['claude-opus-5-5', 20_000])
  })

  it('uses the model set in the admin panel, without the fallback where the model has none', async () => {
    const { sdk, parse } = stubClient(() => reply({ model: 'claude-haiku-5-5' }))
    const result = await createClaudeExtractor(sdk, 'claude-haiku-5-5')(IMAGES)
    const params = parse.mock.calls[0][0]
    expect(params.model).toBe('claude-haiku-5-5')
    expect(params).not.toHaveProperty('fallbacks')
    expect(params.betas).toEqual(['structured-outputs-2025-12-15'])
    expect(result.usage?.model).toBe('claude-haiku-5-5')
  })

  it('returns the menu with its token usage', async () => {
    const { sdk } = stubClient(() => reply())
    expect(await createClaudeExtractor(sdk)(IMAGES)).toEqual({ ok: true, menu: FAKE_MENU, usage: RECORDED })
  })

  it('records the model that answered when a fallback served the request', async () => {
    const { sdk } = stubClient(() => reply({ model: 'claude-opus-5' }))
    const result = await createClaudeExtractor(sdk)(IMAGES)
    expect(result.usage?.model).toBe('claude-opus-5')
  })

  it('treats a refusal (after any fallback) as a failed import and keeps the usage', async () => {
    const { sdk } = stubClient(() => reply({ stop_reason: 'refusal', content: [] }))
    expect(await createClaudeExtractor(sdk)(IMAGES)).toEqual({ ok: false, error: 'refused', usage: RECORDED })
  })

  it('a reply cut off at max_tokens mid-JSON is too long, and keeps the usage so it counts toward the limit', async () => {
    const cut = JSON.stringify(FAKE_MENU).slice(0, 120)
    const { sdk } = stubClient(() => reply({ stop_reason: 'max_tokens', content: [text(cut)] }))
    expect(await createClaudeExtractor(sdk)(IMAGES)).toEqual({ ok: false, error: 'too_long', usage: RECORDED })
  })

  it('a reply that ran out of context window is too long too', async () => {
    const { sdk } = stubClient(() => reply({ stop_reason: 'model_context_window_exceeded', content: [] }))
    expect(await createClaudeExtractor(sdk)(IMAGES)).toEqual({ ok: false, error: 'too_long', usage: RECORDED })
  })

  it('photos that are not a menu', async () => {
    const { sdk } = stubClient(() =>
      reply({ content: [text(JSON.stringify({ ...FAKE_MENU, is_menu: false, categories: [] }))] }),
    )
    expect(await createClaudeExtractor(sdk)(IMAGES)).toMatchObject({ ok: false, error: 'not_a_menu' })
  })

  it.each([
    ['no text block', []],
    ['text that is not JSON', [text('Here is the menu you asked for')]],
    ['JSON that does not match the schema', [text(JSON.stringify({ is_menu: true }))]],
  ])('an answer with %s failed, with its usage', async (_case, content) => {
    const { sdk } = stubClient(() => reply({ content }))
    expect(await createClaudeExtractor(sdk)(IMAGES)).toEqual({ ok: false, error: 'failed', usage: RECORDED })
  })

  it.each([
    ['a rate limit', () => new Anthropic.RateLimitError(429, undefined, 'rate limited', new Headers()), 'busy'],
    ['an overloaded or failing API', () => new Anthropic.InternalServerError(529, undefined, 'overloaded', new Headers()), 'busy'],
    ['a timeout', () => new Anthropic.APIConnectionTimeoutError(), 'busy'],
    ['a wrong key', () => new Anthropic.AuthenticationError(401, undefined, 'invalid x-api-key', new Headers()), 'unavailable'],
    ['no access to the model', () => new Anthropic.PermissionDeniedError(403, undefined, 'forbidden', new Headers()), 'unavailable'],
    ['an unknown model', () => new Anthropic.NotFoundError(404, undefined, 'not found', new Headers()), 'unavailable'],
    ['a base URL the SSRF guard refused', () => new Anthropic.APIConnectionError({ cause: new BlockedUrlError('private_host') }), 'unavailable'],
    ['a request the API refused', () => new Anthropic.BadRequestError(400, undefined, 'invalid request', new Headers()), 'failed'],
    ['another SDK error', () => new Anthropic.AnthropicError('something else'), 'failed'],
  ])('maps %s to a stored code, never the API text', async (_case, makeError, code) => {
    const { sdk } = stubClient(() => {
      throw makeError()
    })
    expect(await createClaudeExtractor(sdk)(IMAGES)).toEqual({ ok: false, error: code, usage: null })
  })

  it('never logs the API text', async () => {
    const log = vi.mocked(console.error)
    const { sdk } = stubClient(() => {
      throw new Anthropic.AuthenticationError(401, undefined, 'secret-looking api text', new Headers())
    })
    await createClaudeExtractor(sdk)(IMAGES)
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret-looking api text')
  })

  it('lets errors that are not from the SDK through', async () => {
    const { sdk } = stubClient(() => {
      throw new TypeError('boom')
    })
    await expect(createClaudeExtractor(sdk)(IMAGES)).rejects.toThrow('boom')
  })
})

describe('createFakeExtractor', () => {
  it('the canned reader answers with the fixture', async () => {
    expect(await createFakeExtractor(0)(IMAGES)).toEqual({ ok: true, menu: FAKE_MENU, usage: null })
  })
})
