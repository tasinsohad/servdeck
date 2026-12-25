import { describe, it, expect } from 'vitest'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { config, SESSION_FRESH_COOKIE } from '@/proxy'

const runs = (url: string, cookies: Record<string, string> = {}) =>
  unstable_doesMiddlewareMatch({ config, url, cookies, nextConfig: {} })

describe('when the proxy runs', () => {
  it('runs on signed-in pages only until the sign-in is known to be fresh', () => {
    for (const url of ['/app', '/app/orders', '/admin', '/admin/restaurants', '/suspended', '/auth/recovery']) {
      expect(runs(url), url).toBe(true)
      expect(runs(url, { [SESSION_FRESH_COOKIE]: '1' }), url).toBe(false)
    }
  })

  it('never runs on pages that do not read a sign-in', () => {
    for (const url of ['/', '/login', '/signup', '/terms', '/p/abc', '/t/abc', '/t/abc/table']) expect(runs(url), url).toBe(false)
  })
})
