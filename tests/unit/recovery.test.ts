import { describe, it, expect } from 'vitest'
import { parseRecoveryHash, recoveryUrl, safeNext } from '@/lib/auth/recovery'
import { qrImageSrc } from '@/lib/auth/totp'

describe('parseRecoveryHash', () => {
  it('reads the session Supabase puts in a recovery link', () => {
    expect(parseRecoveryHash('#access_token=aaa&expires_in=3600&refresh_token=rrr&token_type=bearer&type=recovery')).toEqual({
      access_token: 'aaa',
      refresh_token: 'rrr',
    })
  })

  it('ignores fragments without both tokens or of another kind', () => {
    expect(parseRecoveryHash('')).toBeNull()
    expect(parseRecoveryHash('#error=access_denied&error_description=Email+link+is+invalid')).toBeNull()
    expect(parseRecoveryHash('#access_token=a&refresh_token=r&type=signup')).toBeNull()
  })
})

describe('safeNext and recoveryUrl', () => {
  it('only ever goes to the staff app or the admin area', () => {
    expect(safeNext('/admin')).toBe('/admin')
    expect(safeNext('https://evil.example.com')).toBe('/app')
    expect(safeNext(undefined)).toBe('/app')
    expect(safeNext(['/admin', '/app'])).toBe('/app')
    expect(safeNext('/admin/')).toBe('/app')
    expect(safeNext('//evil.example.com')).toBe('/app')
    expect(recoveryUrl('http://localhost:3000/', '/admin')).toBe('http://localhost:3000/auth/recovery?next=/admin')
  })
})

describe('qrImageSrc', () => {
  it('turns SVG markup into a data URL and keeps data URLs as they are', () => {
    expect(qrImageSrc('<svg a="1"></svg>')).toBe('data:image/svg+xml;utf8,%3Csvg%20a%3D%221%22%3E%3C%2Fsvg%3E')
    expect(qrImageSrc('data:image/svg+xml;utf-8,<svg/>')).toBe('data:image/svg+xml;utf-8,<svg/>')
  })
})
