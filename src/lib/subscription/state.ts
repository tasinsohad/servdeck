// Subscription dates. Every day is an Asia/Dhaka calendar day written 'YYYY-MM-DD' (Dhaka is UTC+6 all year).
// Mirrors public.dhaka_today() and public.subscription_phase() (supabase/migrations/20261205000110_subscriptions.sql).

export const SUBSCRIPTION_PHASES = ['active', 'ending_soon', 'grace', 'paused', 'none'] as const
export type SubscriptionPhase = (typeof SUBSCRIPTION_PHASES)[number]

/** Managers are warned from this many days before the last day (ends_on − today ≤ 7). */
export const ENDING_SOON_DAYS = 7
/** Days after ends_on that everything still works, with a red banner. */
export const GRACE_DAYS = 3

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000

export function isIsoDay(value: string): boolean {
  if (!ISO_DAY.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/** Today in Dhaka. */
export function dhakaToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 6 * 3_600_000).toISOString().slice(0, 10)
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

/** to − from, in days. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)
}

/** Calendar months later, clamped to the month's last day, as Postgres does (31 Jan + 1 month = 28 Feb). */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const index = y * 12 + (m - 1) + months
  const year = Math.floor(index / 12)
  const month = index - year * 12
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month, Math.min(d, last))).toISOString().slice(0, 10)
}

/** The last day of a period of `months` months starting on `startsOn` (SQL: (starts_on + n months) − 1 day). */
export function periodEnd(startsOn: string, months: number): string {
  return addDays(addMonths(startsOn, months), -1)
}

export function subscriptionPhase(endsOn: string | null, today: string): SubscriptionPhase {
  if (!endsOn) return 'none'
  const left = daysBetween(today, endsOn)
  if (left < -GRACE_DAYS) return 'paused'
  if (left < 0) return 'grace'
  if (left <= ENDING_SOON_DAYS) return 'ending_soon'
  return 'active'
}

/** The first day orders are refused. */
export function pausesOn(endsOn: string): string {
  return addDays(endsOn, GRACE_DAYS + 1)
}

export function takesOrders(phase: SubscriptionPhase): boolean {
  return phase !== 'paused'
}
