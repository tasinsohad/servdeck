import { z } from 'zod'
import { toLatinDigits } from '@/lib/money'
import { ACCOUNT_TYPES, PAYMENT_METHODS, normalizeMethod } from '@/lib/bill/payments'

export const MAX_RATE_BP = 3000
const RATE_MESSAGE = 'Enter a rate like 5 or 7.5 (up to 30 %)'

/** A percent typed by a manager ("5", "7.5", "15 %", Bangla digits ok) → basis points 1–3000, or null. */
export function parsePercent(input: string): number | null {
  const cleaned = toLatinDigits(input).replace(/[%\s]/g, '')
  const match = /^(\d{1,2})(?:\.(\d{1,2}))?$/.exec(cleaned)
  if (!match) return null
  const bp = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return bp >= 1 && bp <= MAX_RATE_BP ? bp : null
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
