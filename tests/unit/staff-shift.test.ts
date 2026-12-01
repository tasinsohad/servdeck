import { describe, expect, it } from 'vitest'
import { computeEffectiveShift, formatShiftRange, isInShiftWindow, parseShiftTimePair } from '@/lib/staff/shift'

describe('staff shift schedule helpers', () => {
  it('validates shift start and end pairs', () => {
    expect(parseShiftTimePair('', '')).toEqual({ ok: true, start: null, end: null })
    expect(parseShiftTimePair('09:30', '17:45')).toEqual({ ok: true, start: '09:30:00', end: '17:45:00' })
    expect(parseShiftTimePair('09:30', '').ok).toBe(false)
    expect(parseShiftTimePair('10:00', '10:00').ok).toBe(false)
  })

  it('checks daytime and overnight Asia/Dhaka windows accurately', () => {
    // 14:00+06:00 = 08:00 UTC
    expect(isInShiftWindow('10:00', '22:00', new Date('2026-12-01T08:00:00Z'))).toBe(true)
    // 23:00+06:00 = 17:00 UTC
    expect(isInShiftWindow('10:00', '22:00', new Date('2026-12-01T17:00:00Z'))).toBe(false)
    // 01:00+06:00 on Dec 2 = 19:00 UTC on Dec 1
    expect(isInShiftWindow('18:00', '02:00', new Date('2026-12-01T19:00:00Z'))).toBe(true)
  })

  it('respects manual absent overrides and falls back cleanly when expired', () => {
    const insideShift = new Date('2026-12-01T08:00:00Z') // 14:00 Dhaka
    expect(
      computeEffectiveShift(
        {
          active: true,
          role: 'waiter',
          onShift: true,
          shiftStart: '10:00:00',
          shiftEnd: '22:00:00',
          defaultShiftStart: null,
          defaultShiftEnd: null,
          shiftOverride: 'off',
          shiftOverrideUntil: '2026-12-01T16:00:00Z', // 22:00 Dhaka
        },
        insideShift,
      ),
    ).toMatchObject({ onShift: false, source: 'override_off', effectiveStart: '10:00:00', effectiveEnd: '22:00:00' })

    expect(
      computeEffectiveShift(
        {
          active: true,
          role: 'waiter',
          onShift: false,
          shiftStart: null,
          shiftEnd: null,
          defaultShiftStart: '10:00:00',
          defaultShiftEnd: '22:00:00',
          shiftOverride: 'off',
          shiftOverrideUntil: '2026-12-01T04:00:00Z', // expired
        },
        insideShift,
      ),
    ).toMatchObject({ onShift: true, source: 'schedule', usesDefault: true })
  })

  it('formats shift ranges cleanly', () => {
    expect(formatShiftRange('09:00:00', '21:30:00')).toBe('09:00–21:30')
    expect(formatShiftRange(null, null)).toBeNull()
  })
})
