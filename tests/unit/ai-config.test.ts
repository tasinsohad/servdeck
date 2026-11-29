import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))

const rpc = vi.fn()
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: () => ({ rpc }) }))

import { aiConfig, aiConnection, aiFaked, aiMode, savedKeyFor } from '@/lib/ai/config'
import { createMenuReader, menuReader } from '@/lib/ai/reader'

const PANEL_KEY = 'panel-test-key-not-real'
const ENV_KEY = 'env-test-key-not-real'

function settings(overrides: Record<string, unknown> = {}) {
  return { enabled: true, provider: 'anthropic', model: null, baseUrl: null, key: PANEL_KEY, ...overrides }
}

/** ai_import_ready() as the database derives it from the same row: no key, only whether a usable one is saved. */
function readyFrom(data: unknown) {
  if (!data || typeof data !== 'object' || !('enabled' in data)) return data
  const { key, keyMismatch, keyProvider, ...rest } = data as Record<string, unknown>
  void keyProvider
  return { ...rest, keyReady: Boolean(key) && !keyMismatch }
}

/** Both settings reads answer from one row: ai_runtime_config() with the key, ai_import_ready() without. */
function answer(data: unknown, error: { code: string } | null = null) {
  rpc.mockImplementation(async (fn: string) => ({ data: fn === 'ai_import_ready' ? readyFrom(data) : data, error }))
}

const calledFns = () => rpc.mock.calls.map((call) => call[0])

beforeEach(() => {
  rpc.mockReset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubEnv('SERVDECK_FAKE_AI', '')
  vi.stubEnv('ANTHROPIC_API_KEY', '')
  vi.stubEnv('NODE_ENV', 'test')
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('aiConfig', () => {
  it('uses the canned reader with SERVDECK_FAKE_AI=1 outside production, without reading the settings', async () => {
    vi.stubEnv('SERVDECK_FAKE_AI', '1')
    answer(settings())
    expect(await aiConfig()).toEqual({ mode: 'fake' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('never fakes in production', async () => {
    vi.stubEnv('SERVDECK_FAKE_AI', '1')
    vi.stubEnv('NODE_ENV', 'production')
    answer(settings({ enabled: false }))
    expect(await aiConfig()).toBeNull()
  })

  it('uses the panel key and Claude Opus 5.5 by default', async () => {
    answer(settings())
    expect(await aiConfig()).toEqual({
      mode: 'live',
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      baseUrl: 'https://api.anthropic.com',
      apiKey: PANEL_KEY,
      keySource: 'panel',
    })
    expect(rpc).toHaveBeenCalledWith('ai_runtime_config')
  })

  it('prefers the panel key over ANTHROPIC_API_KEY', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', ENV_KEY)
    answer(settings())
    expect(await aiConfig()).toMatchObject({ apiKey: PANEL_KEY, keySource: 'panel' })
  })

  it('falls back to ANTHROPIC_API_KEY for Anthropic without a saved key', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', ENV_KEY)
    answer(settings({ key: null }))
    expect(await aiConfig()).toMatchObject({ provider: 'anthropic', apiKey: ENV_KEY, keySource: 'env' })
  })

  it('never uses ANTHROPIC_API_KEY for another provider', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', ENV_KEY)
    answer(settings({ provider: 'openai', model: 'vendor-model', key: null }))
    expect(await aiConfig()).toBeNull()
  })

  it('uses another provider with its default base URL and the typed model', async () => {
    answer(settings({ provider: 'nvidia', model: 'vendor/vision-model' }))
    expect(await aiConfig()).toEqual({
      mode: 'live',
      provider: 'nvidia',
      model: 'vendor/vision-model',
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      apiKey: PANEL_KEY,
      keySource: 'panel',
    })
  })

  it('is off while the platform switch is off, even with a key', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', ENV_KEY)
    answer(settings({ enabled: false }))
    expect(await aiConfig()).toBeNull()
  })

  it('is not set up without any key, without a model for a non-Anthropic provider, or without a custom base URL', async () => {
    answer(settings({ key: null }))
    expect(await aiConfig()).toBeNull()
    answer(settings({ provider: 'openai', model: null }))
    expect(await aiConfig()).toBeNull()
    answer(settings({ provider: 'custom', model: 'm', baseUrl: null }))
    expect(await aiConfig()).toBeNull()
  })

  it('is not set up when the settings cannot be read, and never logs the database text', async () => {
    answer(null, { code: 'PGRST202' })
    expect(await aiConfig()).toBeNull()
    answer(null)
    expect(await aiConfig()).toBeNull()
    answer({ enabled: 'yes', provider: 'anthropic' })
    expect(await aiConfig()).toBeNull()
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(PANEL_KEY)
  })

  it('aiMode tells a page fake, live or nothing, never the key', async () => {
    answer(settings())
    expect(await aiMode()).toBe('live')
    answer(settings({ enabled: false }))
    expect(await aiMode()).toBeNull()
    vi.stubEnv('SERVDECK_FAKE_AI', '1')
    expect(await aiMode()).toBe('fake')
  })

  it('aiMode never decrypts the key: it reads ai_import_ready only', async () => {
    answer(settings())
    await aiMode()
    answer(settings({ key: null }))
    expect(await aiMode()).toBeNull()
    vi.stubEnv('ANTHROPIC_API_KEY', ENV_KEY)
    expect(await aiMode()).toBe('live')
    answer(settings({ provider: 'openai', model: 'vision-model', key: null }))
    expect(await aiMode()).toBeNull()
    expect(new Set(calledFns())).toEqual(new Set(['ai_import_ready']))
  })
  it('aiConnection returns the saved connection even while the switch is off (for Test connection)', async () => {
    answer(settings({ enabled: false, provider: 'xai', model: 'grok-vision' }))
    expect(await aiConnection()).toMatchObject({ provider: 'xai', model: 'grok-vision', baseUrl: 'https://api.x.ai/v1' })
  })
})

describe('a key saved for another provider or host', () => {
  it('is never used: the database withholds it, and AI import is not set up', async () => {
    answer(settings({ provider: 'openai', model: 'vision-model', key: null, keyProvider: 'anthropic', keyMismatch: true }))
    expect(await aiConfig()).toBeNull()
    expect(await aiConnection()).toBeNull()
    expect(await aiMode()).toBeNull()
  })

  it('is never used even if a key came back with it', async () => {
    answer(settings({ provider: 'openai', model: 'vision-model', keyProvider: 'anthropic' }))
    expect(await aiConfig()).toBeNull()
    answer(settings({ keyMismatch: true }))
    expect(await aiConfig()).toBeNull()
  })

  it('ANTHROPIC_API_KEY still works for Anthropic on its own host', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', ENV_KEY)
    answer(settings({ key: null, keyProvider: 'openai', keyMismatch: true }))
    expect(await aiConfig()).toMatchObject({ provider: 'anthropic', apiKey: ENV_KEY, keySource: 'env' })
    answer(settings({ key: null, baseUrl: 'https://api.anthropic.com/' }))
    expect(await aiConfig()).toMatchObject({ apiKey: ENV_KEY, keySource: 'env' })
  })

  it('never sends ANTHROPIC_API_KEY to another host, even for provider anthropic', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', ENV_KEY)
    answer(settings({ key: null, baseUrl: 'https://llm-proxy.example.com' }))
    expect(await aiConfig()).toBeNull()
    expect(await aiConnection()).toBeNull()
    expect(await aiMode()).toBeNull()
  })

})

describe('menuReader', () => {
  it('is null when AI import is not set up', async () => {
    answer(settings({ enabled: false }))
    expect(await menuReader()).toBeNull()
  })

  it('is the canned reader in fake mode', async () => {
    vi.stubEnv('SERVDECK_FAKE_AI', '1')
    expect(await menuReader()).toMatchObject({ mode: 'fake', provider: 'fake', model: null })
  })

  it('records the configured provider and model', async () => {
    answer(settings())
    expect(await menuReader()).toMatchObject({ mode: 'live', provider: 'anthropic', model: 'claude-opus-5-5' })
    answer(settings({ provider: 'openrouter', model: 'vendor/vision-model' }))
    expect(await menuReader()).toMatchObject({ mode: 'live', provider: 'openrouter', model: 'vendor/vision-model' })
  })

  it('sends an OpenAI-compatible reader through the given fetch', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 401 }))
    const reader = createMenuReader(
      { provider: 'google', model: 'vision-model', baseUrl: 'https://example.com/v1', apiKey: PANEL_KEY, keySource: 'panel' },
      fetch,
    )
    expect(await reader.read([{ data: 'aGk=', mediaType: 'image/png' }])).toEqual({ ok: false, error: 'unavailable', usage: null })
    expect(fetch).toHaveBeenCalledWith('https://example.com/v1/chat/completions', expect.objectContaining({ method: 'POST' }))
  })

  it('sends the Claude reader through the given fetch, with no retries', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'x' } }), { status: 401, headers: { 'content-type': 'application/json' } }))
    const reader = createMenuReader(
      { provider: 'anthropic', model: 'claude-opus-5-5', baseUrl: 'https://api.anthropic.com', apiKey: PANEL_KEY, keySource: 'panel' },
      fetch,
    )
    expect(await reader.read([{ data: 'aGk=', mediaType: 'image/png' }])).toEqual({ ok: false, error: 'unavailable', usage: null })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/)
  })
})

describe('savedKeyFor (the model list and Test connection, with settings still being edited)', () => {
  it('hands out the saved key for the same provider and host only', async () => {
    answer(settings({ provider: 'openrouter', model: 'vendor/m', keyProvider: 'openrouter' }))
    expect(await savedKeyFor('openrouter', 'https://openrouter.ai/api/v1')).toBe(PANEL_KEY)
    expect(await savedKeyFor('openai', 'https://api.openai.com/v1')).toBeNull()
    expect(await savedKeyFor('openrouter', 'https://proxy.example.com/v1')).toBeNull()
  })

  it('never hands out a key the database marks as saved for another provider or host', async () => {
    answer(settings({ provider: 'openai', model: 'm', key: null, keyProvider: 'anthropic', keyMismatch: true }))
    expect(await savedKeyFor('openai', 'https://api.openai.com/v1')).toBeNull()
    answer(settings({ provider: 'openai', model: 'm', keyProvider: 'anthropic' }))
    expect(await savedKeyFor('openai', 'https://api.openai.com/v1')).toBeNull()
  })

  it('falls back to ANTHROPIC_API_KEY for Anthropic on its own host only', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', ENV_KEY)
    answer(settings({ provider: 'openai', model: 'm', keyProvider: 'openai' }))
    expect(await savedKeyFor('anthropic', 'https://api.anthropic.com')).toBe(ENV_KEY)
    expect(await savedKeyFor('anthropic', 'https://llm-proxy.example.com')).toBeNull()
    expect(await savedKeyFor('openai', 'https://api.openai.com/v1')).toBe(PANEL_KEY)
  })
})

describe('aiFaked', () => {
  it('is on only with SERVDECK_FAKE_AI=1 outside production', () => {
    expect(aiFaked()).toBe(false)
    vi.stubEnv('SERVDECK_FAKE_AI', '1')
    expect(aiFaked()).toBe(true)
    vi.stubEnv('NODE_ENV', 'production')
    expect(aiFaked()).toBe(false)
  })
})
