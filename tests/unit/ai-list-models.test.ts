import { describe, it, expect, vi, beforeEach } from 'vitest'
import Anthropic from '@anthropic-ai/sdk'

vi.mock('server-only', () => ({}))

import { fakeModels, listModels, MAX_MODELS, modelsFromList } from '@/lib/ai/providers/list-models'

// Stand-in fetch and Anthropic client only: no test here reaches a real provider.

const KEY = 'sk-test-dummy-key-1a2b'

function json(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init })
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('modelsFromList', () => {
  it('keeps chat models, sorted, and leaves out embeddings, speech and image generation', () => {
    const body = {
      data: [
        { id: 'gpt-vision-b' },
        { id: 'text-embedding-3-small' },
        { id: 'whisper-1' },
        { id: 'tts-1' },
        { id: 'dall-e-3' },
        { id: 'gpt-image-1' },
        { id: 'omni-moderation-latest' },
        { id: 'gpt-vision-a' },
        { id: 'gpt-vision-a' },
        { id: 'has spaces' },
        { nope: true },
      ],
    }
    expect(modelsFromList('openai', body)).toEqual([
      { id: 'gpt-vision-a', label: 'gpt-vision-a' },
      { id: 'gpt-vision-b', label: 'gpt-vision-b' },
    ])
  })

  it('uses OpenRouter’s names and keeps only models that take images, in its order', () => {
    const body = {
      data: [
        { id: 'vendor/new-vision', name: 'Vendor: New Vision', architecture: { input_modalities: ['text', 'image'] } },
        { id: 'vendor/text-only', name: 'Text only', architecture: { input_modalities: ['text'] } },
        { id: 'vendor/old-vision', name: 'Old Vision', architecture: { input_modalities: ['image', 'text'] } },
      ],
    }
    expect(modelsFromList('openrouter', body)).toEqual([
      { id: 'vendor/new-vision', label: 'Vendor: New Vision (vendor/new-vision)' },
      { id: 'vendor/old-vision', label: 'Old Vision (vendor/old-vision)' },
    ])
  })

  it('drops Gemini’s "models/" prefix (its chat completions take the bare name)', () => {
    expect(modelsFromList('google', { data: [{ id: 'models/gemini-vision' }, { id: 'models/text-embedding-004' }] })).toEqual([
      { id: 'gemini-vision', label: 'gemini-vision' },
    ])
  })

  it('refuses an answer without a data list and cuts a very long one', () => {
    expect(modelsFromList('openai', { models: [] })).toBeNull()
    expect(modelsFromList('openai', null)).toBeNull()
    const many = { data: Array.from({ length: MAX_MODELS + 50 }, (_, i) => ({ id: `m-${String(i).padStart(5, '0')}` })) }
    expect(modelsFromList('openai', many)).toHaveLength(MAX_MODELS)
  })
})

describe('listModels (OpenAI-compatible)', () => {
  const SETTINGS = { provider: 'openai' as const, baseUrl: 'https://api.openai.com/v1', apiKey: KEY }

  it('asks GET /models with the key as a bearer token', async () => {
    const fetch = vi.fn(async () => json({ data: [{ id: 'vision-model' }] }))
    expect(await listModels(SETTINGS, { fetch })).toEqual({ ok: true, models: [{ id: 'vision-model', label: 'vision-model' }] })
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.openai.com/v1/models')
    expect(init.method).toBe('GET')
    expect(init.headers).toEqual({ authorization: `Bearer ${KEY}` })
  })

  it.each([
    [401, 'wrong_key'],
    [403, 'wrong_key'],
    [404, 'failed'],
    [429, 'busy'],
    [503, 'busy'],
  ])('words HTTP %i as %s and never logs the key or the provider’s text', async (status, reason) => {
    const fetch = vi.fn(async () => json({ error: `bad key ${KEY}` }, { status }))
    expect(await listModels(SETTINGS, { fetch })).toEqual({ ok: false, reason })
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(KEY)
  })

  it('treats a network failure as unreachable and a timeout as busy', async () => {
    expect(await listModels(SETTINGS, { fetch: async () => Promise.reject(new TypeError('fetch failed')) })).toEqual({
      ok: false,
      reason: 'unreachable',
    })
    const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' })
    expect(await listModels(SETTINGS, { fetch: async () => Promise.reject(timeout) })).toEqual({ ok: false, reason: 'busy' })
  })

  it('refuses an unreadable or oversized answer', async () => {
    expect(await listModels(SETTINGS, { fetch: async () => new Response('not json') })).toEqual({ ok: false, reason: 'failed' })
    const huge = new Response('x', { headers: { 'content-length': String(10 * 1024 * 1024) } })
    expect(await listModels(SETTINGS, { fetch: async () => huge })).toEqual({ ok: false, reason: 'failed' })
  })
})

describe('listModels (Anthropic)', () => {
  const SETTINGS = { provider: 'anthropic' as const, baseUrl: 'https://api.anthropic.com', apiKey: KEY }

  function client(models: unknown[] | Error) {
    return {
      models: {
        list: vi.fn(() => {
          if (models instanceof Error) {
            return {
              async *[Symbol.asyncIterator]() {
                throw models
              },
            }
          }
          return {
            async *[Symbol.asyncIterator]() {
              yield* models
            },
          }
        }),
      },
    } as unknown as Anthropic
  }

  it('lists the models with their names, newest first, leaving out ones that cannot read images', async () => {
    const anthropic = client([
      { id: 'claude-new', display_name: 'Claude New', capabilities: { image_input: { supported: true } } },
      { id: 'claude-text', display_name: 'Claude Text', capabilities: { image_input: { supported: false } } },
      { id: 'claude-old', display_name: 'Claude Old', capabilities: null },
    ])
    expect(await listModels(SETTINGS, { anthropic })).toEqual({
      ok: true,
      models: [
        { id: 'claude-new', label: 'Claude New (claude-new)' },
        { id: 'claude-old', label: 'Claude Old (claude-old)' },
      ],
    })
  })

  it('words a refused key as wrong_key', async () => {
    const error = new Anthropic.AuthenticationError(401, { error: 'nope' }, 'nope', new Headers())
    expect(await listModels(SETTINGS, { anthropic: client(error) })).toEqual({ ok: false, reason: 'wrong_key' })
  })
})

describe('fakeModels', () => {
  it('is a small canned list (SERVDECK_FAKE_AI), with vendor names where the provider uses them', () => {
    expect(fakeModels('openrouter')[0].id).toBe('example-vendor/example-vision-model')
    expect(fakeModels('openai').map((m) => m.id)).toEqual(['example-vision-model', 'example-vision-model-mini'])
  })
})
