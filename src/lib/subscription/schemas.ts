import { z } from 'zod'
import { staffDateFormat } from '@/lib/i18n/staff'
import type { Lang } from '@/lib/i18n'
import { SUBSCRIPTION_KINDS, SUBSCRIPTION_PAYMENT_METHODS } from './plans'
import { SUBSCRIPTION_PHASES } from './state'

const PLANS = ['trial', 'starter', 'standard', 'pro', 'custom', 'free'] as const

export const mySubscriptionSchema = z.object({
  plan: z.enum(PLANS),
  kind: z.enum(SUBSCRIPTION_KINDS).nullable(),
  endsOn: z.string().nullable(),
  today: z.string(),
  phase: z.enum(SUBSCRIPTION_PHASES),
  periods: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(SUBSCRIPTION_KINDS),
      plan: z.enum(PLANS),
      startsOn: z.string(),
      endsOn: z.string(),
      monthlyPrice: z.number().int().positive().nullable(),
    }),
  ),
  payments: z.array(
    z.object({
      id: z.string(),
      periodId: z.string(),
      amount: z.number().int().positive(),
      method: z.enum(SUBSCRIPTION_PAYMENT_METHODS),
      reference: z.string().nullable(),
      paidOn: z.string(),
    }),
  ),
  contact: z.object({
    phone: z.string().nullable(),
    whatsapp: z.string().nullable(),
    bkash: z.string().nullable(),
  }),
})
export type MySubscription = z.infer<typeof mySubscriptionSchema>

export function formatSubscriptionDay(lang: Lang, isoDay: string | null): string {
  if (!isoDay) return '—'
  const date = new Date(`${isoDay}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return '—'
  return staffDateFormat(lang, { day: 'numeric', month: 'short', year: 'numeric' }).format(date)
}
