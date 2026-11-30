import { describe, it, expect } from 'vitest'
import { normalizeBdMobile, staffLoginEmail, loginEmailFor, formatBdMobile } from '@/lib/phone'

describe('normalizeBdMobile', () => {
  it.each([
    ['01712345678', '+8801712345678'],
    ['01712-345678', '+8801712345678'],
    ['+880 1712 345678', '+8801712345678'],
    ['8801912345678', '+8801912345678'],
    ['1312345678', '+8801312345678'],
    ['০১৭১২-৩৪৫৬৭৮', '+8801712345678'],
  ])('normalises %s', (input, expected) => {
    expect(normalizeBdMobile(input)).toBe(expected)
  })
  it.each(['12345', '01212345678', '0171234567', '017123456789', 'abc', ''])('rejects %s', (input) => {
    expect(normalizeBdMobile(input)).toBeNull()
  })
})

describe('staffLoginEmail', () => {
  it('derives the hidden login email from the number', () => {
    expect(staffLoginEmail('+8801712345678', 'staff.example.com')).toBe('8801712345678@staff.example.com')
  })
})

describe('loginEmailFor', () => {
  it('passes emails through, trimmed and lowercased', () => {
    expect(loginEmailFor(' Maya@Example.com ', 'staff.example.com')).toBe('maya@example.com')
  })
  it('converts a mobile number to its login email', () => {
    expect(loginEmailFor('01712-345678', 'staff.example.com')).toBe('8801712345678@staff.example.com')
  })
  it('returns null for anything else', () => {
    expect(loginEmailFor('maya', 'staff.example.com')).toBeNull()
  })
})

describe('formatBdMobile', () => {
  it('formats E.164 for display', () => {
    expect(formatBdMobile('+8801712345678')).toBe('01712-345678')
  })
})
