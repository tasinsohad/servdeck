import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import Anthropic from '@anthropic-ai/sdk'

vi.mock('server-only', () => ({}))

import { FAKE_MENU } from '@/lib/ai/fake-menu'
import { MENU_JSON_SYSTEM_PROMPT } from '@/lib/ai/menu-prompt'
import {
  MAX_RESPONSE_BYTES,
  createOpenAiCompatibleExtractor,
  parseMenuJson,
  readCappedText,
} from '@/lib/ai/providers/openai-compatible'
import { BlockedUrlError } from '@/lib/ai/providers/ssrf'
import { testConnection, type ConnectionSettings } from '@/lib/ai/providers/test-connection'
import type { MenuImage } from '@/lib/ai/types'

const IMAGES: MenuImage[] = [{ data: 'aGVsbG8=', mediaType: 'image/webp' }]
const KEY = 'test-key-not-real'
const BASE = 'https://llm.example.com/v1'

function completion(content: unknown, overrides: Record<string, unknown> = {}, finish = 'stop') {
  return {
    model: 'vendor/vision-model-2026',
    choices: [{ finish_reason: finish, message: { role: 'assistant', content } }],
    usage: { prompt_tokens: 3000, completion_tokens: 1200, prompt_tokens_details: { cached_tokens: 1000 } },
    ...overrides,
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** A stand-in fetch answering each call in turn. No request leaves the test. */
function stubFetch(...answers: Array<() => Response | Promise<Response>>) {
  let call = 0
  const fetch = vi.fn<(input: string | URL | Request, init?: RequestInit) => Promise<Response>>(async () => {
    const answer = answers[Math.min(call, answers.length - 1)]
    call += 1
    return answer()
  })
  const bodies = () => fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
  return { fetch, bodies }
}

function extractor(fetch: ReturnType<typeof stubFetch>['fetch']) {
  return createOpenAiCompatibleExtractor({ baseUrl: `${BASE}/`, apiKey: KEY, model: 'vendor/vision-model', fetch })
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('createOpenAiCompatibleExtractor', () => {
  it('posts the photos as data URLs with JSON mode and the bearer key', async () => {
    const { fetch, bodies } = stubFetch(() => json(completion(JSON.stringify(FAKE_MENU))))
    const result = await extractor(fetch)(IMAGES)
    expect(result).toEqual({
      ok: true,
      menu: FAKE_MENU,
      usage: { model: 'vendor/vision-model-2026', inputTokens: 2000, outputTokens: 1200, cacheReadTokens: 1000, cacheWriteTokens: 0 },
    })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe(`${BASE}/chat/completions`)
    expect(init).toMatchObject({ method: 'POST', headers: { authorization: `Bearer ${KEY}` } })
    expect(bodies()[0]).toEqual({
      model: 'vendor/vision-model',
      response_format: { type: 'json_object' },
      max_tokens: 16_000,
      messages: [
        { role: 'system', content: MENU_JSON_SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: 'data:image/webp;base64,aGVsbG8=' } },
            { type: 'text', text: 'Read the restaurant menu in this photo and return it in the requested format.' },
          ],
        },
      ],
    })
  })

  it('reads JSON wrapped in a code fence', async () => {
    const { fetch } = stubFetch(() => json(completion(`Here it is:\n\`\`\`json\n${JSON.stringify(FAKE_MENU)}\n\`\`\``)))
    expect(await extractor(fetch)(IMAGES)).toMatchObject({ ok: true, menu: FAKE_MENU })
  })

  it('retries once without JSON mode when the provider rejects it', async () => {
    const { fetch, bodies } = stubFetch(
      () => json({ error: { message: 'response_format not supported' } }, 400),
      () => json(completion(JSON.stringify(FAKE_MENU))),
    )
    expect(await extractor(fetch)(IMAGES)).toMatchObject({ ok: true, menu: FAKE_MENU })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(bodies()[1]).not.toHaveProperty('response_format')
    expect(bodies()[1]).not.toHaveProperty('max_tokens')
  })

  it('asks once to repair an answer that does not match the schema, and adds up the tokens', async () => {
    const { fetch, bodies } = stubFetch(
      () => json(completion('{"is_menu": true, "categories": "oops"}')),
      () => json(completion(JSON.stringify(FAKE_MENU))),
    )
    const result = await extractor(fetch)(IMAGES)
    expect(result).toMatchObject({ ok: true, menu: FAKE_MENU, usage: { inputTokens: 4000, outputTokens: 2400 } })
    expect(fetch).toHaveBeenCalledTimes(2)
    const repair = bodies()[1]
    expect(repair.response_format).toEqual({ type: 'json_object' })
    expect(repair.messages).toHaveLength(1)
    expect(repair.messages[0].content).toContain('Return only valid JSON for this schema')
    expect(repair.messages[0].content).toContain('"categories": "oops"')
  })

  it('fails when the repaired answer is still not valid', async () => {
    const { fetch } = stubFetch(() => json(completion('not json at all')))
    expect(await extractor(fetch)(IMAGES)).toMatchObject({ ok: false, error: 'failed' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it.each([
    [401, 'unavailable'],
    [403, 'unavailable'],
    [404, 'unavailable'],
    [429, 'busy'],
    [500, 'busy'],
    [503, 'busy'],
    [413, 'failed'],
  ])('maps HTTP %i to %s without retrying', async (status, code) => {
    const { fetch } = stubFetch(() => json({ error: { message: 'provider text' } }, status))
    expect(await extractor(fetch)(IMAGES)).toEqual({ ok: false, error: code, usage: null })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('provider text')
  })

  it('a timeout or a dropped connection is busy', async () => {
    const timeout = stubFetch(() => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    })
    expect(await extractor(timeout.fetch)(IMAGES)).toEqual({ ok: false, error: 'busy', usage: null })
    const dropped = stubFetch(() => {
      throw new TypeError('fetch failed')
    })
    expect(await extractor(dropped.fetch)(IMAGES)).toEqual({ ok: false, error: 'busy', usage: null })
  })

  it('a base URL the SSRF guard refused is unavailable', async () => {
    const { fetch } = stubFetch(() => {
      throw new BlockedUrlError('private_host')
    })
    expect(await extractor(fetch)(IMAGES)).toEqual({ ok: false, error: 'unavailable', usage: null })
  })

  it('refuses an answer over 2 MB: by its content-length, or while reading a body without one', async () => {
    const declared = stubFetch(
      () => new Response('{}', { status: 200, headers: { 'content-length': String(MAX_RESPONSE_BYTES + 1) } }),
    )
    expect(await extractor(declared.fetch)(IMAGES)).toEqual({ ok: false, error: 'failed', usage: null })
    const streamed = stubFetch(() => {
      const chunk = new Uint8Array(512 * 1024).fill(0x20)
      let sent = 0
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          sent += 1
          if (sent > 8) controller.close()
          else controller.enqueue(chunk)
        },
      })
      return new Response(body, { status: 200 })
    })
    expect(await extractor(streamed.fetch)(IMAGES)).toEqual({ ok: false, error: 'failed', usage: null })
    expect(console.error).toHaveBeenCalledWith('menu reader answer too large')
  })

  it('readCappedText reads a body up to the cap', async () => {
    expect(await readCappedText(new Response('hello'), 5)).toBe('hello')
    await expect(readCappedText(new Response('hello!'), 5)).rejects.toThrow('AI response too large')
  })

  it('a reply that is not JSON at all failed', async () => {
    const { fetch } = stubFetch(() => new Response('<html>gateway</html>', { status: 200 }))
    expect(await extractor(fetch)(IMAGES)).toEqual({ ok: false, error: 'failed', usage: null })
  })

  it('an answer cut off at the length limit is too long', async () => {
    const { fetch } = stubFetch(() => json(completion('{"is_menu": true, "categ', {}, 'length')))
    expect(await extractor(fetch)(IMAGES)).toMatchObject({ ok: false, error: 'too_long' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('a refusal or a content filter is refused', async () => {
    const refusal = stubFetch(() =>
      json({ choices: [{ finish_reason: 'stop', message: { content: null, refusal: 'I cannot help' } }] }),
    )
    expect(await extractor(refusal.fetch)(IMAGES)).toMatchObject({ ok: false, error: 'refused' })
    const filtered = stubFetch(() => json(completion('', {}, 'content_filter')))
    expect(await extractor(filtered.fetch)(IMAGES)).toMatchObject({ ok: false, error: 'refused' })
  })

  it('photos that are not a menu', async () => {
    const { fetch } = stubFetch(() => json(completion(JSON.stringify({ ...FAKE_MENU, is_menu: false, categories: [] }))))
    expect(await extractor(fetch)(IMAGES)).toMatchObject({ ok: false, error: 'not_a_menu' })
  })

  it('records the configured model and no tokens when the provider reports none', async () => {
    const { fetch } = stubFetch(() => json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(FAKE_MENU) } }] }))
    expect((await extractor(fetch)(IMAGES)).usage).toEqual({
      model: 'vendor/vision-model',
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    })
  })
})

describe('parseMenuJson', () => {
  it('accepts only answers that match the schema', () => {
    expect(parseMenuJson(JSON.stringify(FAKE_MENU))).toEqual(FAKE_MENU)
    expect(parseMenuJson('{"is_menu": true}')).toBeNull()
    expect(parseMenuJson('')).toBeNull()
  })
})

describe('testConnection', () => {
  const compat: ConnectionSettings = { provider: 'openai', model: 'vendor/vision-model', baseUrl: BASE, apiKey: KEY }

  it('sends one tiny text-only request', async () => {
    const { fetch, bodies } = stubFetch(() => json(completion('OK')))
    expect(await testConnection(compat, { fetch })).toEqual({ ok: true })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][0]).toBe(`${BASE}/chat/completions`)
    expect(bodies()[0]).toEqual({ model: 'vendor/vision-model', messages: [{ role: 'user', content: 'Reply with the word OK.' }] })
    expect(fetch.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
  })

  it.each([
    [401, 'wrong_key'],
    [403, 'wrong_key'],
    [404, 'model_not_found'],
    [429, 'busy'],
    [502, 'busy'],
    [400, 'failed'],
  ])('maps HTTP %i to %s', async (status, reason) => {
    const { fetch } = stubFetch(() => json({ error: { message: 'raw provider text' } }, status))
    const result = await testConnection(compat, { fetch })
    expect(result).toEqual({ ok: false, reason })
    expect(JSON.stringify(result)).not.toContain('raw provider text')
  })

  it('a refused or unreachable host is unreachable; a timeout is busy', async () => {
    const blocked = stubFetch(() => {
      throw new BlockedUrlError('redirect')
    })
    expect(await testConnection(compat, { fetch: blocked.fetch })).toEqual({ ok: false, reason: 'unreachable' })
    const dns = stubFetch(() => {
      throw new TypeError('fetch failed')
    })
    expect(await testConnection(compat, { fetch: dns.fetch })).toEqual({ ok: false, reason: 'unreachable' })
    const slow = stubFetch(() => {
      throw new DOMException('timed out', 'TimeoutError')
    })
    expect(await testConnection(compat, { fetch: slow.fetch })).toEqual({ ok: false, reason: 'busy' })
  })

  describe('Anthropic', () => {
    const settings: ConnectionSettings = {
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      baseUrl: 'https://api.anthropic.com',
      apiKey: KEY,
    }

    function stubAnthropic(answer: () => unknown) {
      const create = vi.fn<(params: Record<string, unknown>) => Promise<unknown>>(async () => answer())
      return { client: { messages: { create } } as unknown as Anthropic, create }
    }

    it('sends one tiny message with the saved model', async () => {
      const { client, create } = stubAnthropic(() => ({ stop_reason: 'max_tokens' }))
      expect(await testConnection(settings, { anthropic: client })).toEqual({ ok: true })
      expect(create).toHaveBeenCalledWith({
        model: 'claude-opus-5-5',
        max_tokens: 16,
        messages: [{ role: 'user', content: 'Reply with the word OK.' }],
      })
    })

    it.each([
      ['a wrong key', () => new Anthropic.AuthenticationError(401, undefined, 'x', new Headers()), 'wrong_key'],
      ['an unknown model', () => new Anthropic.NotFoundError(404, undefined, 'x', new Headers()), 'model_not_found'],
      ['a rate limit', () => new Anthropic.RateLimitError(429, undefined, 'x', new Headers()), 'busy'],
      ['an overload', () => new Anthropic.InternalServerError(529, undefined, 'x', new Headers()), 'busy'],
      ['a timeout', () => new Anthropic.APIConnectionTimeoutError(), 'busy'],
      ['no connection', () => new Anthropic.APIConnectionError({ cause: new TypeError('fetch failed') }), 'unreachable'],
      ['a refused base URL', () => new Anthropic.APIConnectionError({ cause: new BlockedUrlError('private_host') }), 'unreachable'],
      ['a bad request', () => new Anthropic.BadRequestError(400, undefined, 'x', new Headers()), 'failed'],
    ])('maps %s to %s', async (_case, makeError, reason) => {
      const { client } = stubAnthropic(() => {
        throw makeError()
      })
      expect(await testConnection(settings, { anthropic: client })).toEqual({ ok: false, reason })
    })
  })
})
