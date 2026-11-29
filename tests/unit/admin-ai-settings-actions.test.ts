import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  role: 'owner' as 'owner' | 'support',
  suffix: '',
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  rpcError: null as { code: string; message: string } | null,
  revalidated: [] as string[],
  tags: [] as string[],
  connection: null as Record<string, unknown> | null,
  testResult: { ok: true } as { ok: true } | { ok: false; reason: string },
  testCalls: [] as unknown[],
  baseUrlProblem: null as string | null,
}))

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => {
    state.revalidated.push(path)
  },
  revalidateTag: (tag: string) => {
    state.tags.push(tag)
  },
}))
vi.mock('@/lib/admin/auth', async () => {
  const { can, OWNER_ONLY_MESSAGE } = await vi.importActual<typeof import('@/lib/admin/permissions')>('@/lib/admin/permissions')
  return {
    adminFor: async (action: Parameters<typeof can>[1]) =>
      can(state.role, action)
        ? { ok: true, admin: { userId: `a-${state.role}${state.suffix}`, email: 'olive@example.com', role: state.role, aal: 'aal2', startedAt: 0 } }
        : { ok: false, error: OWNER_ONLY_MESSAGE },
    requestIp: async () => '203.0.113.5',
  }
})
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push({ fn, args })
      return { data: null, error: state.rpcError }
    },
  }),
}))
vi.mock('@/lib/ai/config', () => ({ aiConnection: async () => state.connection }))
vi.mock('@/lib/ai/providers/test-connection', () => ({
  testConnection: async (settings: unknown) => {
    state.testCalls.push(settings)
    if (state.testResult.ok === false && state.testResult.reason === 'throw') throw new Error('boom sk-secret')
    return state.testResult
  },
}))
vi.mock('@/lib/ai/providers/ssrf', () => ({ baseUrlProblem: async () => state.baseUrlProblem }))

import { removeAiKey, saveAiKey, saveAiSettings, testAiConnection } from '@/app/admin/(panel)/settings/actions'
import { keyStatusText } from '@/lib/admin/ai-key'
import { aiProviderOptions, aiSettingsForRole } from '@/lib/admin/ai-settings'
import { createCooldown } from '@/lib/admin/cooldown'
import { OWNER_ONLY_MESSAGE } from '@/lib/admin/permissions'

const KEY = 'sk-test-dummy-key-1a2b'

function form(fields: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

beforeEach(() => {
  state.role = 'owner'
  state.suffix = ''
  state.rpc = []
  state.rpcError = null
  state.revalidated = []
  state.tags = []
  state.connection = null
  state.testResult = { ok: true }
  state.testCalls = []
  state.baseUrlProblem = null
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('saveAiSettings', () => {
  const FIELDS = { enabled: 'on', provider: 'anthropic', model: '', baseUrl: '', reason: 'Launch AI import' }

  it('is for owner admins only', async () => {
    state.role = 'support'
    expect(await saveAiSettings({}, form(FIELDS))).toEqual({ error: OWNER_ONLY_MESSAGE })
    expect(state.rpc).toEqual([])
  })

  it('saves the switch, provider, model and base URL with the admin id from the session', async () => {
    expect(await saveAiSettings({}, form(FIELDS))).toEqual({ message: 'AI settings saved.' })
    expect(state.rpc).toEqual([
      {
        fn: 'admin_set_ai_settings',
        args: {
          p_admin_id: 'a-owner',
          p_enabled: true,
          p_provider: 'anthropic',
          p_model: '',
          p_base_url: '',
          p_reason: 'Launch AI import',
          p_ip: '203.0.113.5',
        },
      },
    ])
    expect(state.tags).toEqual(['ai-settings'])
    expect(state.revalidated).toEqual(['/admin/settings', '/admin'])
  })

  it('turns the switch off when the box is not ticked and normalizes the base URL', async () => {
    const { enabled: _enabled, ...off } = FIELDS
    void _enabled
    await saveAiSettings({}, form({ ...off, provider: 'openrouter', model: ' vendor/model ', baseUrl: 'https://openrouter.ai/api/v1/' }))
    expect(state.rpc[0].args).toMatchObject({
      p_enabled: false,
      p_provider: 'openrouter',
      p_model: 'vendor/model',
      p_base_url: 'https://openrouter.ai/api/v1',
    })
  })

  it.each([
    [{ provider: 'gpt' }, 'Choose a provider.'],
    [{ provider: 'openai', model: '' }, 'Type the model name. Use a model that reads images.'],
    [{ provider: 'custom', model: 'm1', baseUrl: '' }, 'A custom provider needs a base URL.'],
    [{ provider: 'custom', model: 'm1', baseUrl: 'http://example.com/v1' }, 'The base URL must start with https://.'],
    [{ model: 'has spaces' }, 'Model names use letters, numbers and . _ - : / @ + (up to 120 characters, no spaces).'],
    [{ reason: 'no' }, 'Give a reason of at least 3 characters'],
  ])('refuses %o', async (change, error) => {
    expect(await saveAiSettings({}, form({ ...FIELDS, ...change }))).toMatchObject({ error })
    expect(state.rpc).toEqual([])
  })

  it('refuses a base URL on a private network', async () => {
    state.baseUrlProblem = 'private_host'
    const result = await saveAiSettings({}, form({ ...FIELDS, provider: 'custom', model: 'm1', baseUrl: 'https://10.0.0.5/v1' }))
    expect(result.error).toMatch(/private or local address/)
    expect(state.rpc).toEqual([])
  })

  it('maps database refusals to short messages', async () => {
    state.rpcError = { code: '22023', message: 'invalid_ai_settings' }
    expect((await saveAiSettings({}, form(FIELDS))).error).toMatch(/^Check the AI settings/)
    state.rpcError = { code: '42501', message: 'owner_only' }
    expect((await saveAiSettings({}, form(FIELDS))).error).toBe(OWNER_ONLY_MESSAGE)
  })
})

describe('saveAiKey', () => {
  it('is for owner admins only', async () => {
    state.role = 'support'
    expect(await saveAiKey({}, form({ apiKey: KEY, reason: 'New key' }))).toEqual({ error: OWNER_ONLY_MESSAGE })
    expect(state.rpc).toEqual([])
  })

  it('saves the key and never sends it back', async () => {
    const result = await saveAiKey({}, form({ apiKey: ` ${KEY} `, reason: 'New key' }))
    expect(result).toEqual({ message: 'Key saved.' })
    expect(JSON.stringify(result)).not.toContain(KEY)
    expect(state.rpc).toEqual([
      { fn: 'admin_set_ai_key', args: { p_admin_id: 'a-owner', p_key: KEY, p_reason: 'New key', p_ip: '203.0.113.5' } },
    ])
    expect(state.tags).toEqual(['ai-settings'])
  })

  it.each([['short'], ['has a space in it'], ['x'.repeat(501)]])('refuses the key %s without echoing it', async (key) => {
    const result = await saveAiKey({}, form({ apiKey: key, reason: 'New key' }))
    expect(result).toEqual({ error: 'The API key must be 10–500 characters with no spaces.', values: { reason: 'New key' } })
    expect(state.rpc).toEqual([])
  })

  it('keeps only the reason when the reason or the database refuses', async () => {
    const short = await saveAiKey({}, form({ apiKey: KEY, reason: 'x' }))
    expect(short.values).toEqual({ reason: 'x' })
    state.rpcError = { code: '22023', message: 'invalid_ai_key' }
    const refused = await saveAiKey({}, form({ apiKey: KEY, reason: 'New key' }))
    expect(refused).toEqual({ error: 'The API key must be 10–500 characters with no spaces.', values: { reason: 'New key' } })
    expect(JSON.stringify([short, refused])).not.toContain(KEY)
  })

  it('never logs the key when the database fails unexpectedly', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    state.rpcError = { code: 'XX000', message: 'boom' }
    expect((await saveAiKey({}, form({ apiKey: KEY, reason: 'New key' }))).error).toBeTruthy()
    expect(JSON.stringify(log.mock.calls)).not.toContain(KEY)
  })
})

describe('removeAiKey', () => {
  it('is for owner admins only', async () => {
    state.role = 'support'
    expect(await removeAiKey({}, form({ reason: 'Rotating' }))).toEqual({ error: OWNER_ONLY_MESSAGE })
  })

  it('needs a reason, then removes the key', async () => {
    expect((await removeAiKey({}, form({ reason: '' }))).error).toBe('Give a reason of at least 3 characters')
    expect(await removeAiKey({}, form({ reason: 'Rotating' }))).toEqual({ message: 'Key removed.' })
    expect(state.rpc).toEqual([
      { fn: 'admin_clear_ai_key', args: { p_admin_id: 'a-owner', p_reason: 'Rotating', p_ip: '203.0.113.5' } },
    ])
  })
})

describe('testAiConnection', () => {
  const CONNECTION = { provider: 'openai', model: 'm1', baseUrl: 'https://api.openai.com/v1', apiKey: KEY, keySource: 'panel' }
  // Each test acts as a different admin: the action allows one test per admin every 10 seconds.
  let n = 0
  function asNewOwner() {
    state.role = 'owner'
    n += 1
    state.suffix = `-${n}`
    return n
  }

  it('is for owner admins only', async () => {
    state.role = 'support'
    expect(await testAiConnection()).toEqual({ error: OWNER_ONLY_MESSAGE })
    expect(state.testCalls).toEqual([])
  })

  it('asks for settings first when nothing usable is saved', async () => {
    asNewOwner()
    expect(await testAiConnection()).toEqual({ error: 'Save a provider, a model and an API key first.' })
  })

  it('says Connected and never returns the key', async () => {
    vi.useFakeTimers({ now: 1_000_000 })
    state.connection = CONNECTION
    const result = await testAiConnection()
    expect(result).toEqual({ message: 'Connected.' })
    expect(state.testCalls).toEqual([CONNECTION])
    expect(JSON.stringify(result)).not.toContain(KEY)
    // A second test right away is refused; after 10 seconds it runs again.
    expect(await testAiConnection()).toEqual({ error: 'Wait a few seconds before testing again.' })
    vi.setSystemTime(1_010_000)
    expect(await testAiConnection()).toEqual({ message: 'Connected.' })
    vi.useRealTimers()
  })

  it.each([
    ['wrong_key', 'Wrong key.'],
    ['model_not_found', 'Model not found.'],
    ['unreachable', "Can't reach the server."],
    ['busy', 'The provider is busy, try again.'],
    ['failed', "Didn't work."],
    ['throw', "Didn't work."],
  ])('words %s as a short reason', async (reason, error) => {
    vi.useFakeTimers({ now: 2_000_000 + asNewOwner() * 60_000 })
    state.connection = CONNECTION
    state.testResult = { ok: false, reason }
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await testAiConnection()).toEqual({ error })
    expect(JSON.stringify(log.mock.calls)).not.toContain('sk-')
    vi.useRealTimers()
  })
})

describe('aiSettingsForRole', () => {
  const AI = {
    enabled: true,
    provider: 'anthropic',
    model: null,
    baseUrl: null,
    keySaved: true,
    keyLast4: '1a2b',
    keyProvider: 'anthropic',
    keyMismatch: false,
    updatedAt: '',
  }
  it('shows the last 4 only to owner admins', () => {
    expect(aiSettingsForRole(AI, 'owner').keyLast4).toBe('1a2b')
    expect(aiSettingsForRole(AI, 'support')).toEqual({ ...AI, keyLast4: null })
  })
})

describe('keyStatusText', () => {
  const AI = {
    enabled: true,
    provider: 'openai',
    model: 'vision-model',
    baseUrl: null,
    keySaved: true,
    keyLast4: '1a2b',
    keyProvider: 'openai',
    keyMismatch: false,
    updatedAt: '',
  }
  const providers = aiProviderOptions()
  it('says a usable key is saved, with its last 4 for owners', () => {
    expect(keyStatusText(AI, providers)).toBe('Key saved · ends in 1a2b')
    expect(keyStatusText({ ...AI, keyLast4: null }, providers)).toBe('Key saved')
    expect(keyStatusText({ ...AI, keySaved: false, keyLast4: null, keyProvider: null }, providers)).toBe('No key saved')
  })
  it('never says "Key saved" for a key saved for another provider or host', () => {
    expect(keyStatusText({ ...AI, keyProvider: 'anthropic', keyMismatch: true }, providers)).toBe(
      'The saved key is for Anthropic — save a key for OpenAI',
    )
    expect(keyStatusText({ ...AI, keyMismatch: true }, providers)).toBe(
      'The saved key is for another base URL — save a key for this one',
    )
  })
})

describe('createCooldown', () => {
  it('lets each key go once per period', () => {
    const cooldown = createCooldown(10_000)
    expect(cooldown.take('a', 0)).toBe(true)
    expect(cooldown.take('a', 9_999)).toBe(false)
    expect(cooldown.take('b', 9_999)).toBe(true)
    expect(cooldown.take('a', 10_000)).toBe(true)
  })
})
