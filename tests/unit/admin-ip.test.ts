import { describe, it, expect } from 'vitest'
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
