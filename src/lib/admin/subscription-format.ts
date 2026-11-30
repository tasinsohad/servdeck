import type { SubscriptionKind, SubscriptionPaymentMethod } from '@/lib/subscription/plans'
import { daysBetween, pausesOn, type SubscriptionPhase } from '@/lib/subscription/state'

const ISO_DATE = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

const MONTH_FORMAT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  month: 'short',
  year: 'numeric',
})

/** '2026-12-05' -> '5 Dec 2026'. */
export function formatIsoDay(day: string | null): string {
  if (!day) return '—'
  const date = new Date(`${day}T00:00:00Z`)
  return Number.isNaN(date.getTime()) ? '—' : ISO_DATE.format(date)
}

/** '2026-11' -> 'Nov 2026'. */
export function formatYearMonth(ym: string): string {
  const date = new Date(`${ym}-01T00:00:00Z`)
  return Number.isNaN(date.getTime()) ? ym : MONTH_FORMAT.format(date)
}

export function periodRangeText(startsOn: string, endsOn: string): string {
  return `${formatIsoDay(startsOn)} – ${formatIsoDay(endsOn)}`
}

export const PHASE_LABEL: Record<SubscriptionPhase, string> = {
  active: 'Active',
  ending_soon: 'Ending soon',
  grace: 'Grace',
  paused: 'Paused',
  none: 'No period',
}

export const PHASE_CHIP_CLASS: Record<SubscriptionPhase, string> = {
  active: 'bg-brand-tint text-brand-strong',
  ending_soon: 'bg-amber-50 text-amber-800',
  grace: 'bg-red-50 text-red-700',
  paused: 'bg-red-100 text-red-800',
  none: 'bg-mist text-neutral-600',
}

export const SUBSCRIPTION_KIND_LABEL: Record<SubscriptionKind, string> = {
  trial: 'Trial',
  paid: 'Paid',
  complimentary: 'Complimentary',
}

export const PAYMENT_METHOD_LABEL: Record<SubscriptionPaymentMethod, string> = {
  cash: 'Cash',
  bkash: 'bKash',
  nagad: 'Nagad',
  rocket: 'Rocket',
  bank_transfer: 'Bank transfer',
  card: 'Card',
  other: 'Other',
}

export function subscriptionPhaseBadge(phase: SubscriptionPhase, kind: SubscriptionKind | null): string {
  if (kind === 'trial' && (phase === 'active' || phase === 'ending_soon')) return 'Trial'
  return PHASE_LABEL[phase]
}

export function subscriptionSummaryText(
  phase: SubscriptionPhase,
  kind: SubscriptionKind | null,
  endsOn: string | null,
  today: string,
): string {
  if (!endsOn || phase === 'none') return 'No subscription period on record'
  const label = kind === 'trial' ? 'Trial' : kind === 'complimentary' ? 'Complimentary period' : 'Subscription'
  if (phase === 'paused') return `${label} ended ${formatIsoDay(endsOn)} · paused since ${formatIsoDay(pausesOn(endsOn))}`
  if (phase === 'grace') return `${label} ended ${formatIsoDay(endsOn)} · pauses ${formatIsoDay(pausesOn(endsOn))}`
  const left = daysBetween(today, endsOn)
  if (phase === 'ending_soon') {
    return `${label} ends ${formatIsoDay(endsOn)} (${left === 0 ? 'today' : `${left} day${left === 1 ? '' : 's'} left`})`
  }
  return `${label} active until ${formatIsoDay(endsOn)} (${left} days left)`
}
