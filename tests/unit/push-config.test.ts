import { describe, it, expect, vi, afterEach } from 'vitest'

vi.mock('server-only', () => ({}))

import { bearerMatches, cronSecret, pushConfig } from '@/lib/push/config'

const SECRET = 'c'.repeat(64)

function stubVapid() {
  vi.stubEnv('NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'public-key')
  vi.stubEnv('VAPID_PRIVATE_KEY', 'private-key')
  vi.stubEnv('VAPID_SUBJECT', 'mailto:push@servdeck.app')
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('pushConfig', () => {
  it('reads the VAPID keys and subject', () => {
    stubVapid()
    expect(pushConfig()).toEqual({
      publicKey: 'public-key',
      privateKey: 'private-key',
      subject: 'mailto:push@servdeck.app',
    })
  })

  it.each(['NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'])('is null without %s', (name) => {
    stubVapid()
    vi.stubEnv(name, '')
    expect(pushConfig()).toBeNull()
  })
})

describe('cronSecret', () => {
  it('needs at least 32 characters', () => {
    vi.stubEnv('CRON_SECRET', 'short')
    expect(cronSecret()).toBeNull()
    vi.stubEnv('CRON_SECRET', SECRET)
    expect(cronSecret()).toBe(SECRET)
  })
})

describe('bearerMatches', () => {
  it('accepts exactly "Bearer <secret>"', () => {
    expect(bearerMatches(`Bearer ${SECRET}`, SECRET)).toBe(true)
  })

  it.each([null, '', SECRET, `Basic ${SECRET}`, `Bearer ${SECRET}x`, `Bearer ${'d'.repeat(64)}`, 'Bearer '])(
    'refuses %j',
    (header) => {
      expect(bearerMatches(header, SECRET)).toBe(false)
    },
  )
})
