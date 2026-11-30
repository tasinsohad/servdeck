import { describe, it, expect } from 'vitest'
import {
  addDays,
  addMonths,
  daysBetween,
  dhakaToday,
  isIsoDay,
  pausesOn,
  periodEnd,
  subscriptionPhase,
  takesOrders,
} from '@/lib/subscription/state'

describe('Dhaka days', () => {
  it('turns over at midnight in Dhaka (18:00 UTC)', () => {
    expect(dhakaToday(new Date('2026-12-11T17:59:59Z'))).toBe('2026-12-11')
    expect(dhakaToday(new Date('2026-12-11T18:00:00Z'))).toBe('2026-12-12')
  })

  it('adds days and months like Postgres', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30')
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3)
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2027-11-30', 3)).toBe('2028-02-29')
    expect(addMonths('2026-12-15', 12)).toBe('2027-12-15')
  })

  it('ends a period of N months the day before the same date N months later', () => {
    expect(periodEnd('2026-12-05', 1)).toBe('2027-01-04')
    expect(periodEnd('2026-12-01', 12)).toBe('2027-11-30')
  })

  it('accepts only real calendar days', () => {
    expect(isIsoDay('2026-12-05')).toBe(true)
    expect(isIsoDay('2026-02-30')).toBe(false)
    expect(isIsoDay('5 Dec')).toBe(false)
  })
})

describe('subscriptionPhase (period ends 12 Dec 2026)', () => {
  const END = '2026-12-12'
  it.each([
    ['2026-12-04', 'active'],
    ['2026-12-05', 'ending_soon'],
    ['2026-12-12', 'ending_soon'],
    ['2026-12-13', 'grace'],
    ['2026-12-15', 'grace'],
    ['2026-12-16', 'paused'],
    ['2027-03-01', 'paused'],
  ])('on %s it is %s', (today, phase) => {
    expect(subscriptionPhase(END, today)).toBe(phase)
  })

  it('has no phase without a period', () => {
    expect(subscriptionPhase(null, '2026-12-12')).toBe('none')
  })

  it('pauses at midnight Dhaka time, not UTC', () => {
    expect(subscriptionPhase(END, dhakaToday(new Date('2026-12-15T17:59:59Z')))).toBe('grace')
    expect(subscriptionPhase(END, dhakaToday(new Date('2026-12-15T18:00:00Z')))).toBe('paused')
  })

  it('names the day ordering stops and which phases take orders', () => {
    expect(pausesOn(END)).toBe('2026-12-16')
    expect(takesOrders('grace')).toBe(true)
    expect(takesOrders('none')).toBe(true)
    expect(takesOrders('paused')).toBe(false)
  })
})
