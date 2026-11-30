import { describe, it, expect } from 'vitest'
import { kitchenColumns } from '@/lib/orders/status'
import { closedTabSchema } from '@/lib/overview/schemas'
import { orderPushContextSchema } from '@/lib/push/schemas'
import { orderReadyMessage, pendingOrderMessage } from '@/lib/push/messages'
import type { OpenTab } from '@/lib/orders/schemas'

const order = {
  id: 'o1',
  orderNo: 12,
  roundNo: 1,
  status: 'placed' as const,
  total: 35000,
  placedAt: '2026-12-04T08:00:00+00:00',
  acceptedAt: null,
  etaMinutes: null,
  readyAt: null,
  servedAt: null,
  rejectReason: null,
  items: [],
  placedByName: 'Wasim',
}

describe('parcels outside Live tables', () => {
  it('kitchen tickets carry the parcel and who placed the round', () => {
    const tab: OpenTab = {
      id: 's1',
      kind: 'takeaway',
      tableLabel: 'P7',
      openedAt: '2026-12-04T08:00:00+00:00',
      parcel: { no: 7, customerName: 'Rahim', customerPhone: null, pickupAt: null, handedOverAt: null, fromCounter: false, billNo: null },
      orders: [order],
    }
    const [ticket] = kitchenColumns([tab]).new
    expect(ticket.kind).toBe('takeaway')
    expect(ticket.parcel?.no).toBe(7)
    expect(ticket.placedByName).toBe('Wasim')
  })
  it('the overview reads a closed parcel', () => {
    const tab = closedTabSchema.parse({
      id: 's1',
      tableLabel: 'P7',
      openedAt: 'x',
      closedAt: 'y',
      rounds: 1,
      orderNos: [12],
      total: 35000,
      billNo: 3,
      paid: true,
      items: 'Kacchi (1)',
      kind: 'takeaway',
      parcelNo: 7,
      customerName: 'Rahim',
    })
    expect(tab.parcelNo).toBe(7)
  })
  it('push notifications name a parcel by its number', () => {
    const context = orderPushContextSchema.parse({
      orderId: 'o1',
      restaurantId: 'r1',
      orderNo: 12,
      roundNo: 1,
      status: 'ready',
      tableLabel: 'P7',
      parcelNo: 7,
    })
    expect(context?.parcelNo).toBe(7)
    expect(orderReadyMessage('en', { orderId: 'o1', tableLabel: 'P7', roundNo: 1, orderNo: 12, parcelNo: 7 }).title).toBe(
      'Ready: Parcel #7',
    )
    expect(orderReadyMessage('bn', { orderId: 'o1', tableLabel: 'P7', roundNo: 1, orderNo: 12, parcelNo: 7 }).title).toBe(
      'রেডি: পার্সেল #7',
    )
    expect(pendingOrderMessage('en', { orderId: 'o1', tableLabel: 'P7', roundNo: 1, orderNo: 12, parcelNo: 7 }).title).toBe(
      'New parcel: #7',
    )
    expect(orderReadyMessage('en', { orderId: 'o1', tableLabel: 'T4', roundNo: 1, orderNo: 12 }).title).toBe('Ready: Table T4')
  })
})
