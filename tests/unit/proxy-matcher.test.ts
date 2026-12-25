import { describe, it, expect } from 'vitest'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { GUEST_DEVICE_COOKIE } from '@/lib/orders/guest-device'
import { config, SESSION_FRESH_COOKIE } from '@/proxy'

const runs = (url: string, cookies: Record<string, string> = {}) =>
  unstable_doesMiddlewareMatch({ config, url, cookies, nextConfig: {} })

describe('when the proxy runs', () => {
  it('runs for a guest without a device id, and not once they have one', () => {
    expect(runs('/t/abc')).toBe(true)
    expect(runs('/t/abc/table')).toBe(true)
    expect(runs('/t/abc', { [GUEST_DEVICE_COOKIE]: 'x' })).toBe(false)
    expect(runs('/t/abc', { [SESSION_FRESH_COOKIE]: '1' })).toBe(true)
  })

  it('runs on signed-in pages only until the sign-in is known to be fresh', () => {
    for (const url of ['/app', '/app/orders', '/admin', '/admin/restaurants', '/suspended', '/auth/recovery']) {
      expect(runs(url), url).toBe(true)
      expect(runs(url, { [SESSION_FRESH_COOKIE]: '1' }), url).toBe(false)
      expect(runs(url, { [GUEST_DEVICE_COOKIE]: 'x' }), url).toBe(true)
    }
  })

  it('never runs on pages that do not read a sign-in', () => {
    for (const url of ['/', '/login', '/signup', '/terms', '/p/abc']) expect(runs(url), url).toBe(false)
  })
})
