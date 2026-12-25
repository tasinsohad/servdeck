import { describe, expect, it } from 'vitest'
import { nextRenewal, RENEW_BEFORE_SECONDS, renewalTimes } from '@/lib/supabase/session-expiry'

const NOW = 1_800_000_000_000
const value = (secondsLeft: number, extra = '') =>
  `base64-${Buffer.from(JSON.stringify({ expires_at: NOW / 1000 + secondsLeft, extra })).toString('base64url')}`
const own = (secondsLeft: number) => ({ name: 'sb-ref-auth-token', value: value(secondsLeft) })
const opened = (secondsLeft: number) => ({ name: 'sd-admin-access', value: value(secondsLeft) })

describe('when a sign-in is renewed', () => {
  it('is five minutes before it ends, or now', () => {
    expect(nextRenewal([own(3600)], NOW)).toBe(3600 - RENEW_BEFORE_SECONDS)
    expect(nextRenewal([own(200)], NOW)).toBe(0)
    expect(nextRenewal([own(-5000)], NOW)).toBe(0)
  })

  it('looks at the two sign-ins separately and asks for the earlier one', () => {
    expect(renewalTimes([own(3600), opened(100)], NOW)).toEqual({ own: 3300, opened: 0 })
    expect(nextRenewal([own(3600), opened(1000)], NOW)).toBe(700)
    expect(nextRenewal([own(1000), opened(3600)], NOW)).toBe(700)
    expect(nextRenewal([opened(1000)], NOW)).toBe(700)
  })

  it('reads a session split into more than ten pieces, in any order', () => {
    const whole = value(3600, 'x'.repeat(400))
    const size = Math.ceil(whole.length / 12)
    const pieces = Array.from({ length: 12 }, (_, i) => ({
      name: `sb-ref-auth-token.${i}`,
      value: whole.slice(i * size, (i + 1) * size),
    }))
    expect(nextRenewal(pieces.reverse(), NOW)).toBe(3300)
    expect(nextRenewal(pieces.slice(1), NOW)).toBe(0)
  })

  it('is now for one that cannot be read, and never without a sign-in', () => {
    expect(nextRenewal([{ name: 'sb-ref-auth-token', value: 'base64-garbage' }], NOW)).toBe(0)
    expect(nextRenewal([{ name: 'sb-ref-auth-token', value: '{}' }], NOW)).toBe(0)
    expect(nextRenewal([{ name: 'other', value: 'x' }, { name: 'sb-ref-auth-token-code-verifier', value: 'x' }], NOW)).toBeNull()
  })
})
