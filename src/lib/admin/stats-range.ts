import { addDays, daysBetween, dhakaToday, isIsoDay } from '@/lib/subscription/state'
import { first, type SearchParams } from './query'

export const STATS_PERIODS = ['today', '7d', 'this_month', 'last_month', '30d', '90d', 'custom'] as const
export type StatsPeriod = (typeof STATS_PERIODS)[number]

export const STATS_PERIOD_LABEL: Record<StatsPeriod, string> = {
  today: 'Today',
  '7d': 'Last 7 days',
  this_month: 'This month',
  last_month: 'Last month',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  custom: 'Custom',
}

export const MAX_STATS_DAYS = 366

export type StatsRange = {
  period: StatsPeriod
  from: string
  to: string
}

function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`
}

function previousMonthRange(today: string): { from: string; to: string } {
  const [y, m] = today.split('-').map(Number)
  const prevMonthEnd = new Date(Date.UTC(y, m - 1, 0))
  const to = prevMonthEnd.toISOString().slice(0, 10)
  return { from: monthStart(to), to }
}

/** Resolves the URL period/from/to into a validated [from, to] Dhaka date range of 1..366 days. */
export function parseStatsRange(params: SearchParams, today: string = dhakaToday()): StatsRange {
  const rawPeriod = first(params.period)
  const period: StatsPeriod = (STATS_PERIODS as readonly string[]).includes(rawPeriod) ? (rawPeriod as StatsPeriod) : '7d'

  if (period === 'today') return { period, from: today, to: today }
  if (period === '7d') return { period, from: addDays(today, -6), to: today }
  if (period === 'this_month') return { period, from: monthStart(today), to: today }
  if (period === 'last_month') {
    const prev = previousMonthRange(today)
    return { period, ...prev }
  }
  if (period === '30d') return { period, from: addDays(today, -29), to: today }
  if (period === '90d') return { period, from: addDays(today, -89), to: today }

  const rawFrom = first(params.from)
  const rawTo = first(params.to)
  if (isIsoDay(rawFrom) && isIsoDay(rawTo) && rawFrom <= rawTo && daysBetween(rawFrom, rawTo) < MAX_STATS_DAYS) {
    return { period: 'custom', from: rawFrom, to: rawTo }
  }
  return { period: '7d', from: addDays(today, -6), to: today }
}

export function statsRangeQueryString(range: StatsRange): string {
  const p = new URLSearchParams()
  if (range.period === 'custom') {
    p.set('period', 'custom')
    p.set('from', range.from)
    p.set('to', range.to)
  } else if (range.period !== '7d') {
    p.set('period', range.period)
  }
  const s = p.toString()
  return s ? `?${s}` : ''
}
