import { describe, it, expect } from 'vitest'
import {
  assignPlanFormSchema,
  correctPaymentFormSchema,
  extendSubscriptionFormSchema,
  parseOptionalTaka,
  planPresetFormSchema,
  recordPaymentFormSchema,
  subscriptionSettingsFormSchema,
} from '@/lib/admin/subscription-forms'

describe('parseOptionalTaka', () => {
  it('accepts blank, integer taka, decimals and Bangla digits', () => {
    expect(parseOptionalTaka('')).toEqual({ ok: true, value: null })
    expect(parseOptionalTaka('1999')).toEqual({ ok: true, value: 199900 })
    expect(parseOptionalTaka('৳ 999.50')).toEqual({ ok: true, value: 99950 })
    expect(parseOptionalTaka('১৯৯৯')).toEqual({ ok: true, value: 199900 })
    expect(parseOptionalTaka('-10')).toEqual({ ok: false })
    expect(parseOptionalTaka('abc')).toEqual({ ok: false })
  })
})

describe('planPresetFormSchema', () => {
  const base = {
    plan: 'standard',
    monthlyPriceText: '1999',
    maxTables: '30',
    maxStaff: '15',
    maxDishes: '300',
    storageMb: '250',
    aiImportsPerMonth: '2',
    qrBrandingRemovable: false,
    reason: 'Published pricing',
  }

  it('requires a monthly price for Starter/Standard/Pro but allows blank for Trial/Custom', () => {
    expect(planPresetFormSchema.safeParse(base).success).toBe(true)
    expect(planPresetFormSchema.safeParse({ ...base, monthlyPriceText: '' }).success).toBe(false)
    expect(planPresetFormSchema.safeParse({ ...base, plan: 'custom', monthlyPriceText: '' }).success).toBe(true)
    expect(planPresetFormSchema.safeParse({ ...base, plan: 'trial', monthlyPriceText: '' }).success).toBe(true)
  })
})

describe('subscriptionSettingsFormSchema', () => {
  it('validates trial days and phone characters', () => {
    expect(
      subscriptionSettingsFormSchema.safeParse({
        trialDays: '14',
        renewPhone: '+880 1711-000000',
        renewWhatsapp: '+8801711000000',
        renewBkash: '01711000000',
        reason: 'Updated desk phone',
      }).success,
    ).toBe(true)
    expect(
      subscriptionSettingsFormSchema.safeParse({
        trialDays: '0',
        renewPhone: '',
        renewWhatsapp: '',
        renewBkash: '',
        reason: 'Zero days',
      }).success,
    ).toBe(false)
  })
})

describe('assignPlanFormSchema', () => {
  const base = {
    plan: 'standard',
    kind: 'paid',
    startMode: 'today',
    startsOn: '2026-12-01',
    lengthMode: 'months',
    months: '1',
    endsOn: '',
    monthlyPriceText: '1999',
    note: 'Counter renewal',
    recordPayment: true,
    paymentAmountText: '1999',
    paymentMethod: 'bkash',
    paymentReference: 'TRX123',
    paymentPaidOn: '2026-12-01',
    paymentNote: '',
  }

  it('validates paid assignment with payment and rejects invalid reference', () => {
    expect(assignPlanFormSchema.safeParse(base).success).toBe(true)
    expect(assignPlanFormSchema.safeParse({ ...base, paymentReference: 'bad$ref' }).success).toBe(false)
    expect(assignPlanFormSchema.safeParse({ ...base, kind: 'complimentary', monthlyPriceText: '', recordPayment: false }).success).toBe(true)
  })
})

describe('extend & payment schemas', () => {
  it('checks extend modes and payment corrections', () => {
    expect(extendSubscriptionFormSchema.safeParse({ mode: 'days', days: '15', reason: 'Goodwill' }).success).toBe(true)
    expect(extendSubscriptionFormSchema.safeParse({ mode: 'days', days: '400', reason: 'Too long' }).success).toBe(false)
    expect(
      recordPaymentFormSchema.safeParse({
        periodId: '00000000-0000-4000-8000-000000000001',
        amountText: '1999',
        method: 'cash',
        reference: '',
        paidOn: '',
        note: '',
      }).success,
    ).toBe(true)
    expect(
      correctPaymentFormSchema.safeParse({
        paymentId: '00000000-0000-4000-8000-000000000001',
        amountText: '2000',
        method: 'bank_transfer',
        reference: 'REF-1',
        reason: 'Fixed amount',
      }).success,
    ).toBe(true)
  })
})
