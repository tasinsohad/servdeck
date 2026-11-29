import { describe, it, expect } from 'vitest'
import { renderToString } from 'react-dom/server'
import { createElement } from 'react'
import { parseTabSnapshot, type GuestBill } from '@/lib/orders/schemas'
import { formatRate } from '@/lib/bill/compute'
import { BillBreakdown } from '@/app/t/[qrCode]/table/bill-breakdown'

const tab = { id: 't1', openedAt: '2026-11-29T10:00:00+00:00', orders: [], calls: [] }
const bill: GuestBill = { subtotal: 37000, discount: 0, service: 0, vat: 0, total: 37000, vatBp: 0, vatInclusive: false, serviceBp: 0 }
const html = (b: GuestBill | null, lang: 'en' | 'bn' = 'en') =>
  renderToString(createElement(BillBreakdown, { bill: b, fallbackTotal: 37000, lang })).replace(/<[^>]+>/g, '')

describe('formatRate', () => {
  it.each([
    [1000, '10 %'],
    [750, '7.5 %'],
    [500, '5 %'],
    [5, '0.05 %'],
    [1050, '10.5 %'],
    [3000, '30 %'],
  ])('%i bp', (bp, text) => expect(formatRate(bp)).toBe(text))
})

describe('tab snapshot bill', () => {
  it('accepts null and a full bill', () => {
    expect(parseTabSnapshot({ now: '2026-11-29T10:00:00+00:00', tab, bill: null })?.bill).toBeNull()
    expect(parseTabSnapshot({ now: '2026-11-29T10:00:00+00:00', tab, bill })?.bill).toEqual(bill)
  })
  it('rejects a non-integer amount', () => {
    expect(() => parseTabSnapshot({ now: '2026-11-29T10:00:00+00:00', tab, bill: { ...bill, total: 370.5 } })).toThrow()
  })
})

describe('BillBreakdown', () => {
  it('is one "Total so far" line when nothing applies', () => {
    expect(html(bill)).toContain('Total so far: ৳ 370')
    expect(html(null)).toContain('Total so far: ৳ 370')
    expect(html(bill)).not.toContain('Subtotal')
  })
  it('lists discount, service charge, VAT on top and total', () => {
    const b = { subtotal: 100000, discount: 10000, service: 9000, vat: 4950, total: 103950, vatBp: 500, vatInclusive: false, serviceBp: 1000 }
    const out = html(b)
    expect(out).toContain('Subtotal')
    expect(out).toContain('Discount')
    expect(out).toContain('Service charge 10 %')
    expect(out).toContain('VAT 5 %')
    expect(out).toContain('Total')
    expect(out).toContain('৳ 1039.50')
    expect(html(b, 'bn')).toContain('সার্ভিস চার্জ 10 %')
    expect(html(b, 'bn')).toContain('ভ্যাট 5 %')
    expect(html(b, 'bn')).toContain('সাবটোটাল')
    expect(html(b, 'bn')).toContain('ছাড়')
    expect(html(b, 'bn')).toContain('মোট')
  })
  it('says "Includes VAT" when VAT is in the prices', () => {
    const b = { ...bill, vat: 1762, vatBp: 500, vatInclusive: true }
    expect(html(b)).toContain('Includes VAT ৳ 17.62')
    expect(html(b)).not.toContain('VAT 5 %')
    expect(html(b, 'bn')).toContain('ভ্যাটসহ ৳ 17.62')
  })
  it('shows the single line plus the VAT note when only included VAT applies', () => {
    const b = { ...bill, vat: 1762, vatBp: 500, vatInclusive: true }
    expect(html(b)).toContain('Total so far: ৳ 370')
    expect(html(b)).not.toContain('Subtotal')
  })
  it('service charge only', () => {
    const b = { ...bill, service: 3700, total: 40700, serviceBp: 1000 }
    const out = html(b)
    expect(out).toContain('Subtotal')
    expect(out).toContain('Service charge 10 %')
    expect(out).not.toContain('Discount')
    expect(out).not.toContain('VAT')
    expect(out).toContain('৳ 407')
  })
  it('discount only', () => {
    const b = { ...bill, discount: 3700, total: 33300 }
    const out = html(b)
    expect(out).toContain('Discount')
    expect(out).toContain('−৳ 37')
    expect(out).not.toContain('Service charge')
    expect(out).toContain('৳ 333')
  })
})
