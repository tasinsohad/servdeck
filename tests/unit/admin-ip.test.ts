import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { clientIpFrom } from '@/lib/admin/ip'

describe('clientIpFrom', () => {
  it.each([
    [{ 'x-forwarded-for': '203.0.113.5, 10.0.0.1' }, '203.0.113.5'],
    [{ 'x-real-ip': '198.51.100.7' }, '198.51.100.7'],
    [{ 'x-forwarded-for': '2001:db8::1' }, '2001:db8::1'],
    [{ 'x-forwarded-for': 'not-an-ip' }, null],
    [{}, null],
  ])('%j → %s', (headers, ip) => {
    expect(clientIpFrom(new Headers(headers))).toBe(ip)
  })
})

describe('clientIpFrom on Amplify', () => {
  const forged = new Headers({ 'x-forwarded-for': '1.2.3.4, 203.0.113.5, 10.0.0.1', 'x-real-ip': '1.2.3.4' })

  beforeEach(() => {
    vi.stubEnv('AMPLIFY_APP_NAME', 'servdeck')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('never believes the entry a visitor can write', () => {
    expect(clientIpFrom(forged)).toBeNull()
  })

  it('counts from the end once the position is set', () => {
    vi.stubEnv('CLIENT_IP_HOPS', '2')
    expect(clientIpFrom(forged)).toBe('203.0.113.5')
    expect(clientIpFrom(new Headers({ 'x-forwarded-for': '10.0.0.1' }))).toBeNull()
  })
})
