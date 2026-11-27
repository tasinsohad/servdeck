import { describe, it, expect } from 'vitest'
import { ADMIN_SESSION_MAX_SECONDS, isSessionExpired, sessionStartedAt } from '@/lib/admin/session'

describe('sessionStartedAt', () => {
  it('uses the password sign-in, not the authenticator code', () => {
    expect(
      sessionStartedAt([
        { method: 'totp', timestamp: 2000 },
        { method: 'password', timestamp: 1000 },
        { method: 'mfa/totp', timestamp: 3000 },
      ]),
    ).toBe(1000)
  })

  it('takes the latest first-factor sign-in (a recovery link counts)', () => {
    expect(
      sessionStartedAt([
        { method: 'password', timestamp: 1000 },
        { method: 'otp', timestamp: 1500 },
      ]),
    ).toBe(1500)
  })

  it('is null when the claims carry no timestamps', () => {
    expect(sessionStartedAt(['password', 'totp'])).toBeNull()
    expect(sessionStartedAt(undefined)).toBeNull()
  })
})

describe('isSessionExpired', () => {
  it('ends a session 12 hours after the password sign-in', () => {
    const start = 1_800_000_000
    expect(ADMIN_SESSION_MAX_SECONDS).toBe(12 * 60 * 60)
    expect(isSessionExpired(start, (start + ADMIN_SESSION_MAX_SECONDS) * 1000)).toBe(false)
    expect(isSessionExpired(start, (start + ADMIN_SESSION_MAX_SECONDS + 1) * 1000)).toBe(true)
    expect(isSessionExpired(null, start * 1000)).toBe(true)
  })
})
