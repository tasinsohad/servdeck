import { describe, it, expect, vi, afterEach } from 'vitest'
import { GENERIC_ERROR, fail, parseId, parseQrCode } from '@/lib/actions'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('fail', () => {
  it('logs the details server-side and returns a generic message', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const message = fail('update settings', { code: '42501', message: 'permission denied for table restaurants' })
    expect(message).toBe(GENERIC_ERROR)
    expect(log).toHaveBeenCalledWith('update settings failed', '42501', 'permission denied for table restaurants')
  })
})

describe('parseId', () => {
  it('returns a UUID unchanged', () => {
    expect(parseId('5f0c7a3e-8a4b-4c1d-9e2f-3a4b5c6d7e8f')).toBe('5f0c7a3e-8a4b-4c1d-9e2f-3a4b5c6d7e8f')
  })

  it('lowercases an uppercase or mixed-case UUID', () => {
    expect(parseId('5F0C7A3E-8A4B-4C1D-9E2F-3A4B5C6D7E8F')).toBe('5f0c7a3e-8a4b-4c1d-9e2f-3a4b5c6d7e8f')
    expect(parseId('5f0C7a3E-8A4b-4c1D-9e2F-3A4b5C6d7E8f')).toBe(parseId('5f0c7a3e-8a4b-4c1d-9e2f-3a4b5c6d7e8f'))
  })

  it.each(['', 'abc', '5f0c7a3e', 42, null, undefined])('rejects %s', (value) => {
    expect(parseId(value)).toBeNull()
  })
})

describe('parseQrCode', () => {
  it('accepts a code of up to 64 characters', () => {
    expect(parseQrCode('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001')).toBe('aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001')
    expect(parseQrCode('x'.repeat(64))).toBe('x'.repeat(64))
  })

  it.each(['', 'x'.repeat(65), 42, null, undefined])('refuses %j', (value) => {
    expect(parseQrCode(value)).toBeNull()
  })
})
