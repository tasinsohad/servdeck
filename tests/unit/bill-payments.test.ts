import { describe, it, expect } from 'vitest'
import {
  PAYMENT_METHODS,
  TRX_METHODS,
  PHONE_ACCOUNT_METHODS,
  withDefaults,
  remaining,
  changeFor,
  normalizeMethod,
} from '@/lib/bill/payments'
import { parsePaymentMethodForm } from '@/lib/bill/schemas'

describe('withDefaults', () => {
  it('gives the 7 methods in order with only cash on', () => {
    const all = withDefaults([])
    expect(all.map((m) => m.method)).toEqual([...PAYMENT_METHODS])
    expect(all.filter((m) => m.enabled).map((m) => m.method)).toEqual(['cash'])
    expect(all[0]).toEqual({ method: 'cash', enabled: true, accountNumber: '', accountType: null, qrPath: null })
  })

  it('lets a saved row override the defaults', () => {
    const all = withDefaults([
      { method: 'bkash', enabled: true, account_number: '017 1234 5678', account_type: 'merchant', qr_path: 'r/payments/a.png' },
    ])
    expect(all.find((m) => m.method === 'bkash')).toEqual({
      method: 'bkash',
      enabled: true,
      accountNumber: '017 1234 5678',
      accountType: 'merchant',
      qrPath: 'r/payments/a.png',
    })
    expect(all.find((m) => m.method === 'cash')?.enabled).toBe(true)
  })

  it('shows cash off when it has a row saying so', () => {
    const all = withDefaults([{ method: 'cash', enabled: false, account_number: '', account_type: null, qr_path: null }])
    expect(all[0].enabled).toBe(false)
  })

  it('ignores an unknown account type', () => {
    const all = withDefaults([{ method: 'nagad', enabled: true, account_number: '', account_type: 'weird', qr_path: null }])
    expect(all.find((m) => m.method === 'nagad')?.accountType).toBeNull()
  })
})

describe('method groups', () => {
  it('transaction ids are for the five digital methods', () => {
    expect([...TRX_METHODS]).toEqual(['bkash', 'nagad', 'rocket', 'upay', 'bangla_qr'])
    expect([...PHONE_ACCOUNT_METHODS]).toEqual(['bkash', 'nagad', 'rocket', 'upay'])
  })
})

describe('remaining and changeFor', () => {
  it('remaining never goes below zero', () => {
    expect(remaining(103950, [50000, 30000])).toBe(23950)
    expect(remaining(1000, [600, 600])).toBe(0)
    expect(remaining(1000, [])).toBe(1000)
  })
  it('changeFor is the overpaid part only', () => {
    expect(changeFor(60000, 50000)).toBe(10000)
    expect(changeFor(40000, 50000)).toBe(0)
  })
})

describe('normalizeMethod', () => {
  const base = { enabled: true, accountNumber: '017', accountType: 'personal' as const, qrPath: 'r/payments/a.png' }
  it('cash and card keep nothing', () => {
    expect(normalizeMethod({ ...base, method: 'cash' })).toEqual({ ...base, method: 'cash', accountNumber: '', accountType: null, qrPath: null })
    expect(normalizeMethod({ ...base, method: 'card' }).qrPath).toBeNull()
  })
  it('bangla_qr keeps only the QR', () => {
    expect(normalizeMethod({ ...base, method: 'bangla_qr' })).toEqual({
      ...base,
      method: 'bangla_qr',
      accountNumber: '',
      accountType: null,
    })
  })
  it('phone methods keep everything', () => {
    expect(normalizeMethod({ ...base, method: 'upay' })).toEqual({ ...base, method: 'upay' })
  })
})

function form(fields: Record<string, string>) {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.set(k, v)
  return f
}

describe('parsePaymentMethodForm', () => {
  it('parses a phone method', () => {
    const r = parsePaymentMethodForm(
      form({ method: 'bkash', enabled: 'on', accountNumber: ' 017-1234 5678 ', accountType: 'agent', qrPath: '' }),
    )
    expect(r.success && r.data).toEqual({
      method: 'bkash',
      enabled: true,
      accountNumber: '017-1234 5678',
      accountType: 'agent',
      qrPath: null,
    })
  })
  it('empty account type becomes null and a missing enabled is off', () => {
    const r = parsePaymentMethodForm(form({ method: 'nagad', accountNumber: '', accountType: '' }))
    expect(r.success && r.data).toMatchObject({ enabled: false, accountType: null })
  })
  it('refuses letters in the account number, an unknown method and an unknown type', () => {
    expect(parsePaymentMethodForm(form({ method: 'bkash', accountNumber: '01a' })).success).toBe(false)
    expect(parsePaymentMethodForm(form({ method: 'paypal' })).success).toBe(false)
    expect(parsePaymentMethodForm(form({ method: 'bkash', accountType: 'vip' })).success).toBe(false)
  })
  it('turns Bangla digits into English ones', () => {
    const r = parsePaymentMethodForm(form({ method: 'rocket', accountNumber: '০১৭১২৩৪৫৬৭৮' }))
    expect(r.success && r.data.accountNumber).toBe('01712345678')
  })
})
