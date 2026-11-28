import { describe, it, expect, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import {
  AI_PROVIDERS,
  AI_PROVIDER_INFO,
  isAiProvider,
  normalizeBaseUrl,
  providerAdapter,
  resolveProviderSettings,
} from '@/lib/ai/providers/registry'
import {
  BlockedUrlError,
  assertSafeUrl,
  baseUrlProblem,
  guardedFetch,
  isBlockedAddress,
  isBlockedHostName,
} from '@/lib/ai/providers/ssrf'

describe('provider registry', () => {
  it('lists the seven providers the database allows, in the panel order', () => {
    expect(AI_PROVIDERS).toEqual(['anthropic', 'openai', 'google', 'nvidia', 'openrouter', 'xai', 'custom'])
    expect(isAiProvider('xai')).toBe(true)
    expect(isAiProvider('grok')).toBe(false)
  })

  it('has the default base URLs from the plan, and none for custom', () => {
    expect(Object.fromEntries(AI_PROVIDERS.map((id) => [id, AI_PROVIDER_INFO[id].defaultBaseUrl]))).toEqual({
      anthropic: 'https://api.anthropic.com',
      openai: 'https://api.openai.com/v1',
      google: 'https://generativelanguage.googleapis.com/v1beta/openai',
      nvidia: 'https://integrate.api.nvidia.com/v1',
      openrouter: 'https://openrouter.ai/api/v1',
      xai: 'https://api.x.ai/v1',
      custom: null,
    })
  })

  it('only Anthropic has a default model and its own adapter', () => {
    expect(AI_PROVIDERS.filter((id) => AI_PROVIDER_INFO[id].defaultModel)).toEqual(['anthropic'])
    expect(AI_PROVIDER_INFO.anthropic.defaultModel).toBe('claude-opus-5-5')
    expect(AI_PROVIDERS.map(providerAdapter)).toEqual([
      'anthropic',
      ...Array(6).fill('openai-compatible'),
    ])
  })

  it('fills in the defaults', () => {
    expect(resolveProviderSettings({ provider: 'anthropic' })).toEqual({
      ok: true,
      settings: { provider: 'anthropic', model: 'claude-opus-5-5', baseUrl: 'https://api.anthropic.com' },
    })
    expect(resolveProviderSettings({ provider: 'openrouter', model: ' vendor/vision-model ', baseUrl: '' })).toEqual({
      ok: true,
      settings: { provider: 'openrouter', model: 'vendor/vision-model', baseUrl: 'https://openrouter.ai/api/v1' },
    })
  })

  it('keeps an overridden base URL without its trailing slash', () => {
    expect(resolveProviderSettings({ provider: 'custom', model: 'm-1', baseUrl: 'https://llm.example.com/v1/' })).toEqual({
      ok: true,
      settings: { provider: 'custom', model: 'm-1', baseUrl: 'https://llm.example.com/v1' },
    })
  })

  it.each([
    [{ provider: 'grok', model: 'x' }, 'unknown_provider'],
    [{ provider: 'openai', model: '' }, 'model_required'],
    [{ provider: 'openai', model: 'has spaces' }, 'model_invalid'],
    [{ provider: 'openai', model: 'a'.repeat(121) }, 'model_invalid'],
    [{ provider: 'custom', model: 'm' }, 'base_url_required'],
    [{ provider: 'custom', model: 'm', baseUrl: 'http://llm.example.com/v1' }, 'not_https'],
    [{ provider: 'custom', model: 'm', baseUrl: 'not a url' }, 'invalid'],
    [{ provider: 'custom', model: 'm', baseUrl: 'https://user:pass@llm.example.com' }, 'invalid'],
    [{ provider: 'custom', model: 'm', baseUrl: 'https://llm.example.com/v1?key=1' }, 'invalid'],
    [{ provider: 'custom', model: 'm', baseUrl: `https://example.com/${'a'.repeat(300)}` }, 'too_long'],
  ])('refuses %j (%s)', (input, problem) => {
    expect(resolveProviderSettings(input)).toEqual({ ok: false, problem })
  })

  it('normalizes base URLs', () => {
    expect(normalizeBaseUrl('  https://API.example.com/v1//  ')).toEqual({ ok: true, url: 'https://api.example.com/v1' })
    expect(normalizeBaseUrl('ftp://example.com')).toEqual({ ok: false, problem: 'not_https' })
  })
})

describe('SSRF rules', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '100.100.100.200',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    'fd00:ec2::254',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:a9fe:a9fe',
    '64:ff9b::a9fe:a9fe',
    '2002:a00:1::',
    'not-an-ip',
  ])('blocks %s', (address) => {
    expect(isBlockedAddress(address)).toBe(true)
  })

  it.each(['8.8.8.8', '1.1.1.1', '172.32.0.1', '100.128.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'])(
    'allows the public address %s',
    (address) => {
      expect(isBlockedAddress(address)).toBe(false)
    },
  )

  it.each(['localhost', 'api.localhost', 'metadata.google.internal', 'printer.local', 'intranet', 'x.internal'])(
    'blocks the host name %s',
    (host) => {
      expect(isBlockedHostName(host)).toBe(true)
    },
  )

  it('allows public host names', () => {
    expect(isBlockedHostName('api.openai.com')).toBe(false)
  })

  const publicLookup = vi.fn(async () => [{ address: '104.18.1.1', family: 4 }])

  it('needs https everywhere, also in development', async () => {
    await expect(assertSafeUrl('http://api.example.com/v1', { production: false })).rejects.toMatchObject({
      reason: 'not_https',
    })
  })

  it('in production refuses private IP literals and private DNS answers', async () => {
    await expect(assertSafeUrl('https://169.254.169.254/latest', { production: true })).rejects.toMatchObject({
      reason: 'private_host',
    })
    await expect(assertSafeUrl('https://[::1]/v1', { production: true })).rejects.toMatchObject({ reason: 'private_host' })
    await expect(assertSafeUrl('https://localhost/v1', { production: true })).rejects.toMatchObject({
      reason: 'private_host',
    })
    const mixed = vi.fn(async () => [
      { address: '104.18.1.1', family: 4 },
      { address: '10.0.0.5', family: 4 },
    ])
    await expect(assertSafeUrl('https://rebind.example.com/v1', { production: true, lookup: mixed })).rejects.toMatchObject({
      reason: 'private_host',
    })
    expect(mixed).toHaveBeenCalledWith('rebind.example.com')
  })

  it('in production refuses hosts that do not resolve', async () => {
    const failing = vi.fn(async () => {
      throw new Error('ENOTFOUND')
    })
    expect(await baseUrlProblem('https://nowhere.example.com', { production: true, lookup: failing })).toBe('unresolvable')
  })

  it('in production allows a public host; in development skips the DNS check', async () => {
    expect(await baseUrlProblem('https://api.example.com/v1', { production: true, lookup: publicLookup })).toBeNull()
    const lookup = vi.fn(async () => [{ address: '127.0.0.1', family: 4 }])
    expect(await baseUrlProblem('https://localhost:8443/v1', { production: false, lookup })).toBeNull()
    expect(lookup).not.toHaveBeenCalled()
  })

  it('guardedFetch never follows redirects and refuses a redirect answer', async () => {
    const inner = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }))
    const fetcher = guardedFetch(inner, { production: true, lookup: publicLookup })
    await expect(fetcher('https://api.example.com/v1/chat/completions', { method: 'POST' })).rejects.toBeInstanceOf(
      BlockedUrlError,
    )
    expect(inner).toHaveBeenCalledWith('https://api.example.com/v1/chat/completions', { method: 'POST', redirect: 'manual' })
  })

  it('guardedFetch checks the host before sending anything', async () => {
    const inner = vi.fn(async () => new Response('{}'))
    const fetcher = guardedFetch(inner, { production: true, lookup: publicLookup })
    await expect(fetcher('https://10.0.0.1/v1/chat/completions')).rejects.toMatchObject({ reason: 'private_host' })
    expect(inner).not.toHaveBeenCalled()
    const ok = await fetcher('https://api.example.com/v1/models')
    expect(ok.status).toBe(200)
  })
})
