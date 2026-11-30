import { describe, it, expect } from 'vitest'
import { parseStatsRange, statsRangeQueryString } from '@/lib/admin/stats-range'

describe('parseStatsRange', () => {
  const TODAY = '2026-12-15'

  it('resolves presets cleanly in Dhaka dates', () => {
    expect(parseStatsRange({ period: 'today' }, TODAY)).toEqual({ period: 'today', from: '2026-12-15', to: '2026-12-15' })
    expect(parseStatsRange({ period: '7d' }, TODAY)).toEqual({ period: '7d', from: '2026-12-09', to: '2026-12-15' })
    expect(parseStatsRange({ period: 'this_month' }, TODAY)).toEqual({ period: 'this_month', from: '2026-12-01', to: '2026-12-15' })
    expect(parseStatsRange({ period: 'last_month' }, TODAY)).toEqual({ period: 'last_month', from: '2026-11-01', to: '2026-11-30' })
    expect(parseStatsRange({ period: '30d' }, TODAY)).toEqual({ period: '30d', from: '2026-11-16', to: '2026-12-15' })
  })

  it('handles January last_month across the year boundary', () => {
    expect(parseStatsRange({ period: 'last_month' }, '2027-01-10')).toEqual({
      period: 'last_month',
      from: '2026-12-01',
      to: '2026-12-31',
    })
  })

  it('validates custom ranges up to 366 days and falls back to 7d when invalid', () => {
    expect(parseStatsRange({ period: 'custom', from: '2026-11-01', to: '2026-11-30' }, TODAY)).toEqual({
      period: 'custom',
      from: '2026-11-01',
      to: '2026-11-30',
    })
    expect(parseStatsRange({ period: 'custom', from: '2025-01-01', to: '2026-12-15' }, TODAY).period).toBe('7d')
    expect(parseStatsRange({ period: 'custom', from: '2026-12-10', to: '2026-12-01' }, TODAY).period).toBe('7d')
  })

  it('builds compact URL query strings', () => {
    expect(statsRangeQueryString({ period: '7d', from: '2026-12-09', to: '2026-12-15' })).toBe('')
    expect(statsRangeQueryString({ period: 'today', from: '2026-12-15', to: '2026-12-15' })).toBe('?period=today')
    expect(statsRangeQueryString({ period: 'custom', from: '2026-11-01', to: '2026-11-30' })).toBe(
      '?period=custom&from=2026-11-01&to=2026-11-30',
    )
  })
})
