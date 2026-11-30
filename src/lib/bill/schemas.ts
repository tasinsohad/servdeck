import { z } from 'zod'
import { parseTaka, toLatinDigits } from '@/lib/money'
import { ACCOUNT_TYPES, PAYMENT_METHODS, TRX_METHODS, normalizeMethod } from '@/lib/bill/payments'
import type { Discount } from '@/lib/bill/compute'
import { TAB_KINDS } from '@/lib/orders/schemas'

export const MAX_RATE_BP = 3000
const RATE_MESSAGE = 'Enter a rate like 5 or 7.5 (up to 30 %)'

/** A percent typed by a manager ("5", "7.5", "15 %", Bangla digits ok) → basis points 1–`max` (3000 by default), or null. */
export function parsePercent(input: string, max: number = MAX_RATE_BP): number | null {
  const cleaned = toLatinDigits(input).replace(/[%\s]/g, '')
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(cleaned)
  if (!match) return null
  const bp = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return bp >= 1 && bp <= max ? bp : null
}

/** Basis points → the text a rate field shows: 750 → "7.5", 500 → "5", 0 → "". */
export function bpToPercent(bp: number): string {
  if (!bp) return ''
  const whole = Math.floor(bp / 100)
  const rest = bp % 100
  if (rest === 0) return String(whole)
  return `${whole}.${String(rest).padStart(2, '0').replace(/0$/, '')}`
}

const rateBp = z.number(RATE_MESSAGE).int(RATE_MESSAGE).min(0, RATE_MESSAGE).max(MAX_RATE_BP, RATE_MESSAGE)
const detail = (max: number, message: string) => z.string().trim().max(max, message)

export const billSettingsSchema = z.object({
  vatEnabled: z.boolean(),
  vatRateBp: rateBp,
  vatInclusive: z.boolean(),
  serviceEnabled: z.boolean(),
  serviceRateBp: rateBp,
  address: detail(160, 'Keep the address under 160 characters'),
  phone: detail(40, 'Keep the phone number under 40 characters'),
  bin: detail(40, 'Keep the BIN under 40 characters'),
  footer: detail(120, 'Keep the footer under 120 characters'),
})

export type BillSettings = z.infer<typeof billSettingsSchema>

function text(form: FormData, key: string): string {
  const value = form.get(key)
  return typeof value === 'string' ? value : ''
}

/** A switched-off rate is stored as 0; a switched-on rate must parse. NaN fails the schema with the rate message. */
function rate(on: boolean, input: string): number {
  if (!on) return 0
  return parsePercent(input) ?? Number.NaN
}

export function parseBillSettingsForm(form: FormData) {
  const vatEnabled = form.get('vatEnabled') === 'on'
  const serviceEnabled = form.get('serviceEnabled') === 'on'
  return billSettingsSchema.safeParse({
    vatEnabled,
    vatRateBp: rate(vatEnabled, text(form, 'vatRate')),
    vatInclusive: form.get('vatMode') === 'inclusive',
    serviceEnabled,
    serviceRateBp: rate(serviceEnabled, text(form, 'serviceRate')),
    address: text(form, 'address'),
    phone: text(form, 'phone'),
    bin: text(form, 'bin'),
    footer: text(form, 'footer'),
  })
}

const ACCOUNT_MESSAGE = 'Check the payment method details'

export const paymentMethodSchema = z.object({
  method: z.enum(PAYMENT_METHODS, ACCOUNT_MESSAGE),
  enabled: z.boolean(),
  accountNumber: z.string().regex(/^[0-9+ -]{0,20}$/, 'Enter a phone number with digits only (up to 20 characters)'),
  accountType: z.enum(ACCOUNT_TYPES, ACCOUNT_MESSAGE).nullable(),
  qrPath: z.string().max(200, ACCOUNT_MESSAGE).nullable(),
})

export function parsePaymentMethodForm(form: FormData) {
  const type = text(form, 'accountType')
  const qr = text(form, 'qrPath').trim()
  const parsed = paymentMethodSchema.safeParse({
    method: text(form, 'method'),
    enabled: form.get('enabled') === 'on',
    accountNumber: toLatinDigits(text(form, 'accountNumber')).trim(),
    accountType: type === '' ? null : type,
    qrPath: qr === '' ? null : qr,
  })
  return parsed.success ? { success: true as const, data: normalizeMethod(parsed.data) } : parsed
}

// Take payment (Live tables): the bill preview, discounts and payments.

const money = z.number().int()

/** get_bill_preview / set_bill_discount: today's figures for an open tab. Rates are 0 bp when switched off. */
export const billPreviewSchema = z.object({
  subtotal: money,
  discount: money,
  service: money,
  vat: money,
  total: money,
  terms: z.object({ vatBp: money, vatInclusive: z.boolean(), serviceBp: money }),
  discountTerms: z
    .object({ kind: z.enum(['percent', 'amount']), value: money, reason: z.string() })
    .nullable(),
  payable: z.boolean(),
  methods: z.array(
    z.object({
      method: z.enum(PAYMENT_METHODS),
      enabled: z.boolean(),
      accountNumber: z.string(),
      accountType: z.enum(ACCOUNT_TYPES).nullable(),
      qrPath: z.string().nullable(),
    }),
  ),
})

export type BillPreview = z.infer<typeof billPreviewSchema>

/** pay_bill's result. */
export const paidBillSchema = z.object({ billId: z.string(), billNo: money, total: money })

/** The largest single payment (৳ 10,000,000,000; pay_bill allows up to 10^12 poisha). */
export const MAX_PAYMENT_POISHA = 1_000_000_000_000
export const MAX_PAYMENTS = 10
export const MIN_DISCOUNT_REASON = 3
export const MAX_DISCOUNT_REASON = 140
/** A percent discount: 0.01 % to 100 %. */
export const MAX_DISCOUNT_BP = 10000

export const PAYMENTS_MESSAGE = 'Check the payments and try again'
export const TRX_MESSAGE = 'Enter the transaction ID: 4 to 40 letters, digits or dashes'
export const RECEIVED_MESSAGE = 'The cash received must be at least the amount'
export const DISCOUNT_PERCENT_MESSAGE = 'Enter a discount like 10 or 12.5 (up to 100 %)'
export const DISCOUNT_AMOUNT_MESSAGE = 'Enter a discount amount like 50 or 50.50'
export const DISCOUNT_REASON_MESSAGE = 'Enter a reason of 3 to 140 characters'

const TRX_ID = /^[A-Za-z0-9-]{4,40}$/

/** A payment amount typed by a waiter ("370", "৳ 370.50", Bangla digits ok) → poisha ≥ 1, or null. */
export function parsePaymentAmount(input: string): number | null {
  const poisha = parseTaka(input, MAX_PAYMENT_POISHA)
  return poisha !== null && poisha >= 1 ? poisha : null
}

/** A discount typed in the panel → the Discount computeBill takes, or null when it does not parse. */
export function parseDiscountValue(kind: 'percent' | 'amount', input: string): Discount | null {
  if (kind === 'percent') {
    const bp = parsePercent(input, MAX_DISCOUNT_BP)
    return bp === null ? null : { kind: 'percent', bp }
  }
  const poisha = parsePaymentAmount(input)
  return poisha === null ? null : { kind: 'amount', poisha }
}

export type DiscountInput = { kind: 'percent' | 'amount'; value: number; reason: string } | null

/** The discount form: kind (percent, amount, or none to remove the discount), value and reason. */
export function parseDiscountForm(form: FormData): { ok: true; discount: DiscountInput } | { ok: false; error: string } {
  const kind = text(form, 'kind')
  if (kind === 'none') return { ok: true, discount: null }
  if (kind !== 'percent' && kind !== 'amount') return { ok: false, error: DISCOUNT_PERCENT_MESSAGE }
  const parsed = parseDiscountValue(kind, text(form, 'value'))
  if (!parsed) return { ok: false, error: kind === 'percent' ? DISCOUNT_PERCENT_MESSAGE : DISCOUNT_AMOUNT_MESSAGE }
  const reason = text(form, 'reason').trim()
  if (reason.length < MIN_DISCOUNT_REASON || reason.length > MAX_DISCOUNT_REASON) {
    return { ok: false, error: DISCOUNT_REASON_MESSAGE }
  }
  return { ok: true, discount: { kind, value: parsed.kind === 'percent' ? parsed.bp : parsed.poisha, reason } }
}

const paymentSchema = z
  .object({
    method: z.enum(PAYMENT_METHODS, PAYMENTS_MESSAGE),
    amount: z.number(PAYMENTS_MESSAGE).int(PAYMENTS_MESSAGE).min(1, PAYMENTS_MESSAGE).max(MAX_PAYMENT_POISHA, PAYMENTS_MESSAGE),
    trxId: z.string(PAYMENTS_MESSAGE).trim().optional(),
    received: z.number(PAYMENTS_MESSAGE).int(PAYMENTS_MESSAGE).max(MAX_PAYMENT_POISHA, PAYMENTS_MESSAGE).optional(),
  })
  .superRefine((payment, ctx) => {
    const trx = payment.trxId ?? ''
    if (trx !== '' && (!TRX_METHODS.includes(payment.method) || !TRX_ID.test(trx))) {
      ctx.addIssue({ code: 'custom', message: TRX_METHODS.includes(payment.method) ? TRX_MESSAGE : PAYMENTS_MESSAGE })
    }
    if (payment.received !== undefined) {
      if (payment.method !== 'cash') ctx.addIssue({ code: 'custom', message: PAYMENTS_MESSAGE })
      else if (payment.received < payment.amount) ctx.addIssue({ code: 'custom', message: RECEIVED_MESSAGE })
    }
  })
  .transform(({ trxId, ...payment }) => (trxId ? { ...payment, trxId } : payment))

/** What Pay & close sends: a request id made once per panel opening and up to 10 payments (none only for a ৳ 0 bill). */
export const payInputSchema = z.object({
  requestId: z.uuid(PAYMENTS_MESSAGE),
  payments: z.array(paymentSchema, PAYMENTS_MESSAGE).max(MAX_PAYMENTS, PAYMENTS_MESSAGE),
})

export type PayInput = z.input<typeof payInputSchema>

/** get_bill_for_print: everything a receipt needs. Paid tabs carry their stored figures; open tabs today's (not paid). */
export const billForPrintSchema = z.object({
  restaurant: z.object({
    name: z.string(),
    logoPath: z.string().nullable(),
    address: z.string().nullable(),
    phone: z.string().nullable(),
    bin: z.string().nullable(),
    footer: z.string().nullable(),
  }),
  tableLabel: z.string(),
  // A parcel (get_bill_for_print, 20261204000100): its receipt is headed "Parcel #7 · Rahim".
  kind: z.enum(TAB_KINDS).optional(),
  parcel: z.object({ no: z.number().int().positive(), customerName: z.string() }).nullish(),
  staffName: z.string().nullable(),
  openedAt: z.string(),
  paid: z
    .object({
      billNo: money,
      paidAt: z.string(),
      payments: z.array(
        z.object({
          method: z.enum(PAYMENT_METHODS),
          amount: money,
          trxId: z.string().nullable(),
          received: money.nullable(),
          change: money.nullable(),
        }),
      ),
    })
    .nullable(),
  figures: z.object({
    subtotal: money,
    discount: money,
    service: money,
    vat: money,
    total: money,
    terms: z.object({ vatBp: money, vatInclusive: z.boolean(), serviceBp: money }),
    discountTerms: z
      .object({ kind: z.enum(['percent', 'amount']), value: money, reason: z.string() })
      .nullable(),
  }),
  lines: z.array(
    z.object({
      qty: money,
      nameEn: z.string(),
      nameBn: z.string().nullable(),
      options: z.array(z.object({ nameEn: z.string(), nameBn: z.string() })),
      lineTotal: money,
    }),
  ),
})

export type BillForPrint = z.infer<typeof billForPrintSchema>
