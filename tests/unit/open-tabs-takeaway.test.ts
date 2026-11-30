import { describe, it, expect } from 'vitest'
import { parseOpenTabs, staffPlacedOrderSchema, takeawayPlacedSchema } from '@/lib/orders/schemas'

const order = {
  id: 'o1',
  orderNo: 7,
  roundNo: 1,
  status: 'placed',
  total: 35000,
  placedAt: '2026-12-04T08:05:00.123456+00:00',
  acceptedAt: null,
  etaMinutes: null,
  readyAt: null,
  servedAt: null,
  rejectReason: null,
  items: [],
}

describe('open tabs with parcels', () => {
  it('reads a parcel tab and who placed each round', () => {
    const [tab] = parseOpenTabs([
      {
        id: 's1',
        kind: 'takeaway',
        tableLabel: 'P7',
        openedAt: '2026-12-04T08:00:00+00:00',
        parcel: {
          no: 7,
          customerName: 'Rahim',
          customerPhone: '01712345678',
          pickupAt: '2026-12-04T12:30:00+00:00',
          handedOverAt: null,
          fromCounter: false,
          billNo: null,
        },
        orders: [{ ...order, placedByName: 'Wasim', ticketPrintedAt: '2026-12-04T08:05:02+00:00' }],
      },
    ])
    expect(tab.kind).toBe('takeaway')
    expect(tab.parcel?.customerName).toBe('Rahim')
    expect(tab.orders[0].placedByName).toBe('Wasim')
    expect(tab.orders[0].ticketPrintedAt).toBe('2026-12-04T08:05:02+00:00')
  })
  it('still reads a table tab without the new fields', () => {
    const [tab] = parseOpenTabs([{ id: 's2', tableLabel: 'T4', openedAt: '2026-12-04T08:00:00+00:00', orders: [order] }])
    expect(tab.kind).toBeUndefined()
    expect(tab.parcel).toBeUndefined()
    expect(tab.orders[0].placedByName).toBeUndefined()
  })
  it('refuses a parcel without its number', () => {
    expect(() =>
      parseOpenTabs([{ id: 's3', kind: 'takeaway', tableLabel: 'P1', openedAt: 'x', parcel: { customerName: 'A' }, orders: [] }]),
    ).toThrow()
  })
  it('reads what the order RPCs return', () => {
    expect(
      staffPlacedOrderSchema.parse({ orderId: 'o1', orderNo: 3, status: 'placed', sessionId: 's1', duplicate: false }).sessionId,
    ).toBe('s1')
    expect(
      takeawayPlacedSchema.parse({ orderId: 'o1', orderNo: 3, status: 'pending_confirm', duplicate: false, parcelNo: 2, token: 't' })
        .parcelNo,
    ).toBe(2)
  })
})
