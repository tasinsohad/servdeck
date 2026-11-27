import { describe, it, expect } from 'vitest'
import { base32Decode, totp } from '../../e2e/totp'

// RFC 6238 appendix B (SHA-1 secret "12345678901234567890"), last 6 of the 8-digit values.
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'

describe('totp (e2e helper)', () => {
  it('matches the RFC 6238 test vectors', () => {
    expect(totp(SECRET, 59_000)).toBe('287082')
    expect(totp(SECRET, 1_111_111_109_000)).toBe('081804')
  })

  it('reads setup keys with spaces and lowercase letters', () => {
    expect(base32Decode('gezd gnbv').toString('hex')).toBe(base32Decode('GEZDGNBV').toString('hex'))
    expect(base32Decode('GEZDGNBV').toString()).toBe('12345')
  })
})
