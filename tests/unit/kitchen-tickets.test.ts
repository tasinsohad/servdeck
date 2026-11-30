import { describe, it, expect } from 'vitest'
import { kitchenTicket } from '@/lib/print/ticket'
import { ticketsToClaim } from '@/lib/print/station-queue'
import { layoutReceipt } from '@/lib/print/layout'
import { PAPER } from '@/lib/print/receipt'
import type { Ticket } from '@/lib/orders/status'

const baseTicket: Ticket = {
  id: 'o1',
  orderNo: 12,
  roundNo: 2,
  status: 'placed',
  total: 40000,
  placedAt: '2026-12-04T08:00:00+00:00',
  acceptedAt: null,
  etaMinutes: null,
  readyAt: null,
  servedAt: null,
  rejectReason: null,
  placedByName: 'Wasim',
  ticketPrintedAt: null,
  tableLabel: 'T4',
  kind: 'table',
  parcel: null,
  items: [
    {
      nameEn: 'Chicken Biryani',
      nameBn: 'চিকেন বিরিয়ানি',
      unitPrice: 25000,
      qty: 2,
      lineTotal: 50000,
      note: 'less spicy',
      options: [{ id: 'opt1', nameEn: 'Large', nameBn: 'বড়', priceDelta: 5000 }],
    },
  ],
}

const textsOf = (lines: ReturnType<typeof kitchenTicket>['lines']) =>
  lines.flatMap((line) => (line.kind === 'text' ? [line.text] : []))

describe('kitchenTicket', () => {
  it('draws a table ticket without logo or prices', () => {
    const doc = kitchenTicket(baseTicket, 'en')
    expect(doc.logoUrl).toBeUndefined()
    const texts = textsOf(doc.lines)
    expect(texts).toContain('TABLE T4')
    expect(texts).toContain('Order #12 · Round 2')
    expect(texts).toContain('By Wasim')
    expect(texts).toContain('2 × Chicken Biryani')
    expect(texts).toContain('  Large')
    expect(texts).toContain('  NOTE: less spicy')
    expect(texts.some((t) => t.includes('৳'))).toBe(false)
  })

  it('draws a takeaway banner and Bangla dish names when the station is in Bangla', () => {
    const parcelTicket: Ticket = {
      ...baseTicket,
      kind: 'takeaway',
      tableLabel: 'P7',
      placedByName: null,
      parcel: {
        no: 7,
        customerName: 'Rahim',
        customerPhone: null,
        pickupAt: null,
        handedOverAt: null,
        fromCounter: true,
        billNo: null,
      },
    }
    const texts = textsOf(kitchenTicket(parcelTicket, 'bn').lines)
    expect(texts).toContain('*** টেকঅ্যাওয়ে ***')
    expect(texts).toContain('পার্সেল #7')
    expect(texts).toContain('Rahim')
    expect(texts).toContain('গ্রাহকের অর্ডার')
    expect(texts).toContain('2 × চিকেন বিরিয়ানি')
  })

  it('lays out at both 58 mm and 80 mm widths', () => {
    const measure = (text: string) => text.length * 10
    const doc = kitchenTicket(baseTicket, 'en')
    expect(layoutReceipt(doc.lines, PAPER[58].dots, measure).height).toBeGreaterThan(100)
    expect(layoutReceipt(doc.lines, PAPER[80].dots, measure).height).toBeGreaterThan(100)
  })
})

describe('ticketsToClaim', () => {
  const now = Date.parse('2026-12-04T08:25:00+00:00')
  it('picks unprinted New or Preparing orders from the last 30 minutes, oldest first', () => {
    const t = (id: string, status: Ticket['status'], placedAt: string, ticketPrintedAt: string | null = null): Ticket => ({
      ...baseTicket,
      id,
      status,
      placedAt,
      ticketPrintedAt,
    })
    const queue = ticketsToClaim(
      [
        t('too-old', 'placed', '2026-12-04T07:50:00+00:00'),
        t('already-printed', 'placed', '2026-12-04T08:10:00+00:00', '2026-12-04T08:10:05+00:00'),
        t('ready-skipped', 'ready', '2026-12-04T08:15:00+00:00'),
        t('pending-skipped', 'pending_confirm', '2026-12-04T08:16:00+00:00'),
        t('newer', 'placed', '2026-12-04T08:20:00+00:00'),
        t('older-preparing', 'accepted', '2026-12-04T08:05:00+00:00'),
      ],
      now,
    )
    expect(queue.map((item) => item.id)).toEqual(['older-preparing', 'newer'])
  })
})
