import { describe, it, expect } from 'vitest'
import { effectiveStaffLang, staffDateFormat, staffText, STAFF_LANG_COOKIE } from '@/lib/i18n/staff'

/** Every key path of a dictionary, with 'fn' or 'text' as the leaf kind. */
function shape(value: unknown, path = ''): string[] {
  if (typeof value === 'function') return [`${path}:fn`]
  if (typeof value === 'string') return [`${path}:text`]
  if (value && typeof value === 'object') {
    return Object.keys(value as object)
      .sort()
      .flatMap((key) => shape((value as Record<string, unknown>)[key], path ? `${path}.${key}` : key))
  }
  return [`${path}:${typeof value}`]
}

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (value && typeof value === 'object') return Object.values(value as object).flatMap(strings)
  return []
}

describe('staff dictionaries', () => {
  it('Bangla has exactly the English keys, with the same kinds', () => {
    expect(shape(staffText('bn'))).toEqual(shape(staffText('en')))
  })

  it('no text is empty, and Bangla texts are written in Bangla', () => {
    for (const text of strings(staffText('en'))) expect(text.trim()).not.toBe('')
    for (const text of strings(staffText('bn'))) {
      expect(text.trim()).not.toBe('')
      // Every Bangla text has Bangla letters, unless it is a symbol or a brand name only.
      if (/[A-Za-z]{3,}/.test(text) && !/^English$|Servdeck|bKash|Nagad|Rocket|Upay|QR|ETA/.test(text)) {
        expect(text, text).toMatch(/[ঀ-৿]/)
      }
    }
  })

  it('uses English digits in Bangla text', () => {
    for (const text of strings(staffText('bn'))) expect(text, text).not.toMatch(/[০-৯]/)
  })
})

describe('effectiveStaffLang', () => {
  it('uses the personal choice, else the restaurant default', () => {
    expect(effectiveStaffLang('bn', 'en')).toBe('bn')
    expect(effectiveStaffLang(null, 'bn')).toBe('bn')
    expect(effectiveStaffLang(null, 'en')).toBe('en')
  })
  it('has a cookie for the pages before login', () => {
    expect(STAFF_LANG_COOKIE).toBe('staff_lang')
  })
})

describe('staffDateFormat', () => {
  const at = new Date('2026-11-29T08:05:00Z') // 14:05 in Dhaka
  it('writes Bangla month names with English digits', () => {
    const text = staffDateFormat('bn', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(at)
    expect(text).toContain('নভেম্বর')
    expect(text).toMatch(/29/)
    expect(text).not.toMatch(/[০-৯]/)
  })
  it('writes English in English, in Dhaka time', () => {
    const text = staffDateFormat('en', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at)
    expect(text).toBe('14:05')
  })
  it('defaults to a 24-hour clock with Latin digits in Bangla too', () => {
    expect(staffDateFormat('bn', { hour: '2-digit', minute: '2-digit' }).format(at)).toBe('14:05')
    expect(staffDateFormat('en', { hour: '2-digit', minute: '2-digit' }).format(at)).toBe('14:05')
  })
})
