import { describe, it, expect } from 'vitest'
import { billForPrintSchema } from '@/lib/bill/schemas'
import { billReceipt } from '@/lib/print/receipt'
import { parcelStage, parcelState, parseParcelSnapshot, sortParcels } from '@/lib/orders/parcels'
import type { OpenTab, OrderStatus, TabOrder } from '@/lib/orders/schemas'

function order(id: string, status: OrderStatus): TabOrder {
  return {
    id,
    orderNo: 1,
    roundNo: 1,
    status,
    total: 1000,
    placedAt: '2026-12-04T08:00:00+00:00',
    acceptedAt: null,
    etaMinutes: null,
    readyAt: null,
    servedAt: null,
    rejectReason: status === 'rejected' ? 'x' : null,
    items: [],
  }
}

function parcelTab(id: string, openedAt: string, statuses: OrderStatus[], handedOverAt: string | null = null): OpenTab {
  return {
    id,
    kind: 'takeaway',
    tableLabel: `P${id}`,
    openedAt,
    parcel: { no: Number(id), customerName: 'A', customerPhone: null, pickupAt: null, handedOverAt, fromCounter: false, billNo: null },
    orders: statuses.map((status, index) => order(`${id}-${index}`, status)),
  }
}

describe('parcelState', () => {
  it('follows the rounds, rejected ones left out', () => {
    expect(parcelState({ orders: [] })).toBe('empty')
    expect(parcelState({ orders: [order('a', 'rejected')] })).toBe('empty')
    expect(parcelState({ orders: [order('a', 'pending_confirm')] })).toBe('waiting')
    expect(parcelState({ orders: [order('a', 'ready'), order('b', 'accepted')] })).toBe('kitchen')
    expect(parcelState({ orders: [order('a', 'placed')] })).toBe('kitchen')
    expect(parcelState({ orders: [order('a', 'ready'), order('b', 'rejected'), order('c', 'served')] })).toBe('ready')
  })
  it('is handed over once the counter says so', () => {
    expect(parcelState({ orders: [order('a', 'served')], parcel: { handedOverAt: '2026-12-04T09:00:00+00:00' } })).toBe(
      'handed_over',
    )
  })
})

describe('sortParcels', () => {
  it('puts ready parcels first, then the oldest first', () => {
    const sorted = sortParcels([
      parcelTab('1', '2026-12-04T08:00:00+00:00', ['accepted']),
      parcelTab('2', '2026-12-04T08:10:00+00:00', ['ready']),
      parcelTab('3', '2026-12-04T08:05:00+00:00', ['ready']),
      parcelTab('4', '2026-12-04T07:00:00+00:00', []),
    ])
    expect(sorted.map((tab) => tab.id)).toEqual(['3', '2', '4', '1'])
  })
})

describe('a parcel receipt', () => {
  it('is headed by the parcel and the customer', () => {
    const data = billForPrintSchema.parse({
      restaurant: { name: 'Spice Garden', logoPath: null, address: null, phone: null, bin: null, footer: null },
      tableLabel: 'P7',
      kind: 'takeaway',
      parcel: { no: 7, customerName: 'Rahim' },
      staffName: null,
      openedAt: '2026-12-04T08:00:00+00:00',
      paid: null,
      figures: {
        subtotal: 35000,
        discount: 0,
        service: 0,
        vat: 0,
        total: 35000,
        terms: { vatBp: 0, vatInclusive: false, serviceBp: 0 },
        discountTerms: null,
      },
      lines: [{ qty: 1, nameEn: 'Kacchi', nameBn: 'কাচ্চি', options: [], lineTotal: 35000 }],
    })
    const texts = billReceipt(data, 'en').lines.flatMap((line) => (line.kind === 'text' ? [line.text] : []))
    expect(texts).toContain('Parcel #7 · Rahim')
    expect(texts).not.toContain('Table P7')
    expect(billReceipt(data, 'bn').lines.some((line) => line.kind === 'text' && line.text === 'পার্সেল #7 · Rahim')).toBe(true)
  })
})

describe('guest parcel stage', () => {
  it('tracks waiting -> placed -> preparing -> ready -> collected', () => {
    expect(parcelStage({ status: 'open', handedOverAt: null, orders: [order('a', 'pending_confirm')] })).toBe('waiting')
    expect(parcelStage({ status: 'open', handedOverAt: null, orders: [order('a', 'placed')] })).toBe('placed')
    expect(parcelStage({ status: 'open', handedOverAt: null, orders: [order('a', 'accepted')] })).toBe('preparing')
    expect(parcelStage({ status: 'open', handedOverAt: null, orders: [order('a', 'ready')] })).toBe('ready')
    expect(parcelStage({ status: 'closed', handedOverAt: '2026-12-04T09:00:00Z', orders: [order('a', 'served')] })).toBe('collected')
    expect(parcelStage({ status: 'closed', handedOverAt: null, orders: [order('a', 'rejected')] })).toBe('rejected')
    expect(parseParcelSnapshot(null)).toBeNull()
  })
})
