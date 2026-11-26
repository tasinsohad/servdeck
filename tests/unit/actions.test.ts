import { describe, it, expect, vi, afterEach } from 'vitest'
import { GENERIC_ERROR, fail, parseId } from '@/lib/actions'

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

  it.each(['', 'abc', '5f0c7a3e', 42, null, undefined])('rejects %s', (value) => {
    expect(parseId(value)).toBeNull()
  })
})
