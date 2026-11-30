import { z } from 'zod'
import { parseTaka } from '@/lib/money'
import {
  ASSIGNABLE_PLANS,
  ASSIGN_KINDS,
  MAX_SUBSCRIPTION_PRICE,
  MAX_TRIAL_DAYS,
  PLAN_LENGTHS,
  PRESET_PLANS,
  SUBSCRIPTION_PAYMENT_METHODS,
} from '@/lib/subscription/plans'
import { isIsoDay } from '@/lib/subscription/state'
import { reasonSchema } from './forms'

const REFERENCE_RE = /^[A-Za-z0-9 ./_-]{1,60}$/
const CONTACT_RE = /^[0-9+ -]{0,40}$/

function whole(label: string, min: number, max: number) {
  const range = `${label} must be ${min}–${max}`
  return z.coerce
    .number({ error: `${label} must be a number` })
    .int(`${label} must be a whole number`)
    .min(min, range)
    .max(max, range)
}

/** Parses a taka field into integer poisha (or null if empty). Returns { ok: false } when non-empty & invalid. */
export function parseOptionalTaka(
  raw: string,
  minPoisha = 100,
  maxPoisha = MAX_SUBSCRIPTION_PRICE,
): { ok: true; value: number | null } | { ok: false } {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true, value: null }
  const poisha = parseTaka(trimmed, maxPoisha)
  if (poisha === null || poisha < minPoisha) return { ok: false }
  return { ok: true, value: poisha }
}

export const planPresetFormSchema = z
  .object({
    plan: z.enum(PRESET_PLANS),
    monthlyPriceText: z.string(),
    maxTables: whole('Max tables', 1, 1000),
    maxStaff: whole('Max staff', 1, 500),
    maxDishes: whole('Max dishes', 1, 5000),
    storageMb: whole('Storage (MB)', 1, 100000),
    aiImportsPerMonth: whole('AI imports per month', 0, 1000),
    qrBrandingRemovable: z.boolean(),
    reason: reasonSchema,
  })
  .superRefine((data, ctx) => {
    const price = parseOptionalTaka(data.monthlyPriceText, 1, MAX_SUBSCRIPTION_PRICE)
    if (!price.ok) {
      ctx.addIssue({ code: 'custom', path: ['monthlyPriceText'], message: 'Enter a monthly price up to ৳ 1,000,000' })
      return
    }
    if (data.plan !== 'trial' && data.plan !== 'custom' && price.value === null) {
      ctx.addIssue({ code: 'custom', path: ['monthlyPriceText'], message: 'Enter a monthly price for this plan' })
    }
  })

export const subscriptionSettingsFormSchema = z.object({
  trialDays: whole('Trial days', 1, MAX_TRIAL_DAYS),
  renewPhone: z
    .string()
    .trim()
    .regex(CONTACT_RE, 'Phone must use digits, +, spaces or - (up to 40 characters)'),
  renewWhatsapp: z
    .string()
    .trim()
    .regex(CONTACT_RE, 'WhatsApp must use digits, +, spaces or - (up to 40 characters)'),
  renewBkash: z
    .string()
    .trim()
    .regex(CONTACT_RE, 'bKash number must use digits, +, spaces or - (up to 40 characters)'),
  reason: reasonSchema,
})

const optionalNote = z.string().trim().max(500, 'Keep the note under 500 characters')

export const startTrialFormSchema = z.object({
  days: whole('Trial days', 1, MAX_TRIAL_DAYS),
  note: optionalNote,
})

export const assignPlanFormSchema = z
  .object({
    plan: z.enum(ASSIGNABLE_PLANS, { error: 'Choose a plan' }),
    kind: z.enum(ASSIGN_KINDS, { error: 'Choose Paid or Complimentary' }),
    startMode: z.enum(['today', 'after']),
    startsOn: z.string().refine(isIsoDay, 'Invalid start date'),
    lengthMode: z.enum(['months', 'custom']),
    months: z.coerce.number().int().optional(),
    endsOn: z.string().optional(),
    monthlyPriceText: z.string(),
    note: optionalNote,
    recordPayment: z.boolean(),
    paymentAmountText: z.string(),
    paymentMethod: z.enum(SUBSCRIPTION_PAYMENT_METHODS).optional(),
    paymentReference: z.string().trim(),
    paymentPaidOn: z.string().trim(),
    paymentNote: optionalNote,
  })
  .superRefine((data, ctx) => {
    const price = parseOptionalTaka(data.monthlyPriceText, 1, MAX_SUBSCRIPTION_PRICE)
    if (!price.ok || (data.kind === 'paid' && price.value === null)) {
      ctx.addIssue({ code: 'custom', path: ['monthlyPriceText'], message: 'Paid plans require a monthly price (৳ 1–1,000,000)' })
    }
    if (data.lengthMode === 'months') {
      if (!data.months || !(PLAN_LENGTHS as readonly number[]).includes(data.months)) {
        ctx.addIssue({ code: 'custom', path: ['months'], message: 'Choose 1, 3, 6 or 12 months' })
      }
    } else if (!data.endsOn || !isIsoDay(data.endsOn) || data.endsOn < data.startsOn) {
      ctx.addIssue({ code: 'custom', path: ['endsOn'], message: 'Choose an end date on or after the start date' })
    }
    if (data.kind === 'paid' && data.recordPayment) {
      const amount = parseOptionalTaka(data.paymentAmountText, 1, MAX_SUBSCRIPTION_PRICE * 10)
      if (!amount.ok || amount.value === null) {
        ctx.addIssue({ code: 'custom', path: ['paymentAmountText'], message: 'Enter the payment amount in taka' })
      }
      if (!data.paymentMethod) {
        ctx.addIssue({ code: 'custom', path: ['paymentMethod'], message: 'Choose a payment method' })
      }
      if (data.paymentReference && !REFERENCE_RE.test(data.paymentReference)) {
        ctx.addIssue({ code: 'custom', path: ['paymentReference'], message: 'Reference uses up to 60 letters, numbers, spaces or . / _ -' })
      }
      if (data.paymentPaidOn && !isIsoDay(data.paymentPaidOn)) {
        ctx.addIssue({ code: 'custom', path: ['paymentPaidOn'], message: 'Enter a valid payment date' })
      }
    }
  })

export const extendSubscriptionFormSchema = z
  .object({
    mode: z.enum(['days', 'months', 'date']),
    days: z.coerce.number().int().optional(),
    months: z.coerce.number().int().optional(),
    endsOn: z.string().optional(),
    reason: reasonSchema,
  })
  .superRefine((data, ctx) => {
    if (data.mode === 'days' && (!data.days || data.days < 1 || data.days > 366)) {
      ctx.addIssue({ code: 'custom', path: ['days'], message: 'Days must be 1–366' })
    }
    if (data.mode === 'months' && (!data.months || data.months < 1 || data.months > 12)) {
      ctx.addIssue({ code: 'custom', path: ['months'], message: 'Months must be 1–12' })
    }
    if (data.mode === 'date' && (!data.endsOn || !isIsoDay(data.endsOn))) {
      ctx.addIssue({ code: 'custom', path: ['endsOn'], message: 'Choose a new end date' })
    }
  })

export const recordPaymentFormSchema = z
  .object({
    periodId: z.string().uuid('Choose a period'),
    amountText: z.string(),
    method: z.enum(SUBSCRIPTION_PAYMENT_METHODS, { error: 'Choose a payment method' }),
    reference: z.string().trim(),
    paidOn: z.string().trim(),
    note: optionalNote,
  })
  .superRefine((data, ctx) => {
    const amount = parseOptionalTaka(data.amountText, 1, MAX_SUBSCRIPTION_PRICE * 10)
    if (!amount.ok || amount.value === null) {
      ctx.addIssue({ code: 'custom', path: ['amountText'], message: 'Enter the payment amount in taka' })
    }
    if (data.reference && !REFERENCE_RE.test(data.reference)) {
      ctx.addIssue({ code: 'custom', path: ['reference'], message: 'Reference uses up to 60 letters, numbers, spaces or . / _ -' })
    }
    if (data.paidOn && !isIsoDay(data.paidOn)) {
      ctx.addIssue({ code: 'custom', path: ['paidOn'], message: 'Enter a valid payment date' })
    }
  })

export const correctPaymentFormSchema = z
  .object({
    paymentId: z.string().uuid('Payment not found'),
    amountText: z.string(),
    method: z.enum(SUBSCRIPTION_PAYMENT_METHODS, { error: 'Choose a payment method' }),
    reference: z.string().trim(),
    reason: reasonSchema,
  })
  .superRefine((data, ctx) => {
    const amount = parseOptionalTaka(data.amountText, 1, MAX_SUBSCRIPTION_PRICE * 10)
    if (!amount.ok || amount.value === null) {
      ctx.addIssue({ code: 'custom', path: ['amountText'], message: 'Enter the payment amount in taka' })
    }
    if (data.reference && !REFERENCE_RE.test(data.reference)) {
      ctx.addIssue({ code: 'custom', path: ['reference'], message: 'Reference uses up to 60 letters, numbers, spaces or . / _ -' })
    }
  })
