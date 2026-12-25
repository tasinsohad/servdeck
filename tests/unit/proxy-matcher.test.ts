import { describe, it, expect } from 'vitest'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { config } from '@/proxy'

const runs = (url: string) => unstable_doesMiddlewareMatch({ config, url, nextConfig: {} })

describe('where the proxy runs', () => {
  it('runs on every page that reads a sign-in', () => {
    for (const url of ['/app', '/app/orders', '/admin', '/admin/login/verify', '/suspended', '/auth/recovery']) {
      expect(runs(url), url).toBe(true)
    }
  })

  it('never delays guests or the login pages', () => {
    for (const url of ['/', '/login', '/signup', '/terms', '/p/abc', '/t/abc', '/t/abc/table']) {
      expect(runs(url), url).toBe(false)
    }
  })
})
