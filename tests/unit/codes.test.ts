import { describe, it, expect } from 'vitest'
import { newQrCode, newTempPassword } from '@/lib/codes'

describe('newQrCode', () => {
  it('is 32 lowercase hex chars', () => {
    expect(newQrCode()).toMatch(/^[0-9a-f]{32}$/)
  })
  it('is unique', () => {
    expect(new Set(Array.from({ length: 100 }, newQrCode)).size).toBe(100)
  })
})

describe('newTempPassword', () => {
  it('is 10 chars with no look-alike characters (I, O, l, o, 0, 1)', () => {
    for (let i = 0; i < 50; i++) expect(newTempPassword()).toMatch(/^[A-HJ-NP-Za-km-np-z2-9]{10}$/)
  })
  it('honours a custom length', () => {
    expect(newTempPassword(14)).toHaveLength(14)
  })
  it('is unique', () => {
    expect(new Set(Array.from({ length: 100 }, () => newTempPassword())).size).toBe(100)
  })
})
