import { describe, expect, it } from 'vitest'
import { PAPER, billReceipt, testReceipt, type ReceiptLine } from '@/lib/print/receipt'
import type { BillForPrint } from '@/lib/bill/schemas'

const paid: BillForPrint = {
  restaurant: {
    name: 'Cafe Dhaka',
    logoPath: null,
    address: '12 Road, Gulshan',
    phone: '01700000000',
    bin: '123456',
    footer: 'Thank you!',
  },
  tableLabel: 'T4',
  staffName: 'Rafi',
  openedAt: '2026-11-29T08:00:00Z',
  paid: {
    billNo: 12,
    paidAt: '2026-11-29T09:30:00Z',
    payments: [
      { method: 'cash', amount: 50000, trxId: null, received: 60000, change: 10000 },
      { method: 'bkash', amount: 53950, trxId: 'TRX123', received: null, change: null },
    ],
  },
  figures: {
    subtotal: 115000,
    discount: 11500,
    service: 10350,
    vat: 5100,
    total: 103950,
    terms: { vatBp: 500, vatInclusive: false, serviceBp: 1000 },
    discountTerms: { kind: 'percent', value: 1000, reason: 'Regular guest' },
  },
  lines: [
    { qty: 2, nameEn: 'Kacchi Biryani', nameBn: 'কাচ্চি বিরিয়ানি', options: [{ nameEn: 'Large', nameBn: 'বড়' }], lineTotal: 70000 },
    { qty: 1, nameEn: 'Borhani', nameBn: null, options: [], lineTotal: 45000 },
  ],
}

const texts = (lines: ReceiptLine[]) =>
  lines.map((l) => (l.kind === 'text' ? l.text : l.kind === 'row' ? `${l.left}|${l.right}` : l.kind))

describe('billReceipt', () => {
  it('prints a paid bill in order', () => {
    const { lines } = billReceipt(paid, 'en')
    expect(lines[0]).toEqual({ kind: 'text', text: 'Cafe Dhaka', align: 'center', bold: true, size: 'large' })
    const t = texts(lines)
    const order = [
      '12 Road, Gulshan', '01700000000', 'BIN: 123456', 'divider', 'Table T4', 'Bill #12', 'Served by Rafi', 'divider',
      '2 × Kacchi Biryani|৳ 700', 'Large', 'divider', 'Subtotal|৳ 1150', 'Discount (10 %)|− ৳ 115',
      'Service charge (10 %)|৳ 103.50', 'VAT (5 %)|৳ 51', 'Total|৳ 1039.50', 'divider',
      'Cash ৳ 500 · Received ৳ 600 · Change ৳ 100', 'bKash ৳ 539.50 · TrxID TRX123', 'Thank you!',
    ]
    let at = -1
    for (const want of order) {
      const next = t.findIndex((x, i) => i > at && x.includes(want))
      expect(next, want).toBeGreaterThan(at)
      at = next
    }
    expect(lines.find((l) => l.kind === 'row' && l.left === 'Total')).toMatchObject({ bold: true })
    expect(t.join('\n')).not.toContain('NOT PAID')
  })

  it('marks an unpaid bill and has no bill number', () => {
    const { lines } = billReceipt({ ...paid, paid: null }, 'en')
    expect(lines.some((l) => l.kind === 'text' && l.text === 'NOT PAID' && l.bold && l.align === 'center')).toBe(true)
    expect(texts(lines).join('\n')).not.toContain('Bill #')
  })

  it('shows included VAT under the total', () => {
    const f = { ...paid.figures, terms: { ...paid.figures.terms, vatInclusive: true } }
    const t = texts(billReceipt({ ...paid, figures: f }, 'en').lines)
    expect(t.some((x) => x.startsWith('Includes VAT (5 %)'))).toBe(true)
    expect(t.some((x) => x.startsWith('VAT (5 %)'))).toBe(false)
  })

  it('uses Bangla labels and dish names with English digits', () => {
    const t = texts(billReceipt(paid, 'bn').lines).join('\n')
    expect(t).toContain('কাচ্চি বিরিয়ানি')
    expect(t).toContain('সাবটোটাল')
    expect(t).toContain('নগদ ৳ 500')
    expect(t).toContain('Borhani')
    expect(t).toContain('বড়')
    expect(t).toContain('বিল নম্বর #12')
    expect(t).toContain('টেবিল T4')
    expect(t).toContain('সার্ভ করেছেন Rafi')
    expect(t).not.toMatch(/[০-৯]/)
  })

  it('knows the paper widths', () => {
    expect(PAPER[58]).toEqual({ dots: 384, chars: 32 })
    expect(PAPER[80]).toEqual({ dots: 576, chars: 48 })
  })
})

describe('testReceipt', () => {
  const now = new Date('2026-11-29T09:30:00Z')

  it('prints a short receipt in English', () => {
    const doc = testReceipt('Cafe Dhaka', 'en', now)
    expect(doc.lines[0]).toEqual({ kind: 'text', text: 'Cafe Dhaka', align: 'center', bold: true, size: 'large' })
    expect(doc.lines).toContainEqual({ kind: 'row', left: 'Total', right: '৳ 250.50', bold: true })
    expect(doc.lines.at(-1)).toEqual({ kind: 'gap' })
  })

  it('prints in Bangla for a Bangla-speaking staff member, with English digits', () => {
    const doc = testReceipt('Cafe Dhaka', 'bn', now)
    expect(doc.lines).toContainEqual({ kind: 'row', left: 'মোট', right: '৳ 250.50', bold: true })
    const all = doc.lines.map((line) => JSON.stringify(line)).join(' ')
    expect(all).toMatch(/টেস্ট প্রিন্ট/)
    expect(all).not.toMatch(/[০-৯]/)
  })
})
