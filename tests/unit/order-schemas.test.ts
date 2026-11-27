import { describe, it, expect } from 'vitest'
import { etaSchema, parseOpenTabs, parseTabSnapshot, placedOrderSchema, rejectReasonSchema } from '@/lib/orders/schemas'

const order = {
  id: 'o1',
  orderNo: 42,
  roundNo: 1,
  status: 'accepted',
  total: 30000,
  placedAt: '2026-11-28T10:00:00.123456+00:00',
  acceptedAt: '2026-11-28T10:01:00+00:00',
  etaMinutes: 20,
  readyAt: null,
  servedAt: null,
  rejectReason: null,
  items: [
    {
      nameEn: 'Chicken Biryani',
      nameBn: 'চিকেন বিরিয়ানি',
      unitPrice: 30000,
      qty: 1,
      lineTotal: 30000,
      note: '',
      options: [{ id: 'large', nameEn: 'Large', nameBn: 'বড়', priceDelta: 5000 }],
    },
  ],
}

describe('parseTabSnapshot', () => {
  it('reads a tab as get_tab_by_qr returns it', () => {
    const snapshot = parseTabSnapshot({
      now: '2026-11-28T10:05:00+00:00',
      tab: { id: 't1', openedAt: '2026-11-28T10:00:00+00:00', orders: [order] },
    })
    expect(snapshot?.tab?.orders[0].items[0].options[0].nameEn).toBe('Large')
    expect(snapshot?.tab?.orders[0].status).toBe('accepted')
  })

  it('reads a table that has no open tab', () => {
    expect(parseTabSnapshot({ now: '2026-11-28T10:05:00+00:00', tab: null })).toEqual({
      now: '2026-11-28T10:05:00+00:00',
      tab: null,
    })
  })

  it('returns null for an inactive code', () => {
    expect(parseTabSnapshot(null)).toBeNull()
  })

  it('throws on a status the app does not know', () => {
    const tab = { id: 't1', openedAt: 'x', orders: [{ ...order, status: 'cooking' }] }
    expect(() => parseTabSnapshot({ now: 'x', tab })).toThrow()
  })
})

describe('parseOpenTabs', () => {
  it('reads open tabs with their table label', () => {
    const tabs = parseOpenTabs([{ id: 't1', tableLabel: 'T1', openedAt: 'x', orders: [order] }])
    expect(tabs[0].tableLabel).toBe('T1')
    expect(tabs[0].orders[0].total).toBe(30000)
  })

  it('throws when the RPC returns something else', () => {
    expect(() => parseOpenTabs(null)).toThrow()
  })
})

describe('etaSchema', () => {
  it.each([
    ['20', 20],
    ['1', 1],
    ['180', 180],
  ])('accepts %s minutes', (input, minutes) => {
    expect(etaSchema.parse(input)).toBe(minutes)
  })

  it.each(['0', '181', '12.5', ''])('rejects %j', (input) => {
    const result = etaSchema.safeParse(input)
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe('Wait time must be 1–180 whole minutes')
  })
})

describe('rejectReasonSchema', () => {
  it('trims the reason', () => {
    expect(rejectReasonSchema.parse('  Out of fish ')).toBe('Out of fish')
  })

  it('requires a reason', () => {
    expect(rejectReasonSchema.safeParse('   ').success).toBe(false)
  })

  it('allows 140 characters, counted like Postgres', () => {
    expect(rejectReasonSchema.safeParse('😀'.repeat(140)).success).toBe(true)
    expect(rejectReasonSchema.safeParse('😀'.repeat(141)).success).toBe(false)
  })
})

describe('tab help calls', () => {
  it("reads the tab's help calls", () => {
    const snapshot = parseTabSnapshot({
      now: 'x',
      tab: {
        id: 't1',
        openedAt: 'x',
        orders: [],
        calls: [{ id: 'c1', type: 'water', status: 'claimed', createdAt: 'x', claimedAt: 'x', doneAt: null }],
      },
    })
    expect(snapshot?.tab?.calls[0].status).toBe('claimed')
  })

  it('treats a tab without a calls list as having none', () => {
    expect(parseTabSnapshot({ now: 'x', tab: { id: 't1', openedAt: 'x', orders: [] } })?.tab?.calls).toEqual([])
  })

  it('throws on a call status the app does not know', () => {
    const calls = [{ id: 'c1', type: 'water', status: 'lost', createdAt: 'x', claimedAt: null, doneAt: null }]
    expect(() => parseTabSnapshot({ now: 'x', tab: { id: 't1', openedAt: 'x', orders: [], calls } })).toThrow()
  })
})

describe('order JSON the app refuses', () => {
  it.each([
    ['a negative total', { ...order, total: -1 }],
    ['a fractional total', { ...order, total: 1.5 }],
    ['round 0', { ...order, roundNo: 0 }],
    ['order number 0', { ...order, orderNo: 0 }],
    ['a fractional order number', { ...order, orderNo: 1.5 }],
    ['no order number', { ...order, orderNo: undefined }],
    ['a line with quantity 0', { ...order, items: [{ ...order.items[0], qty: 0 }] }],
    ['a line without a name', { ...order, items: [{ ...order.items[0], nameEn: undefined }] }],
    ['an order without lines', { ...order, items: undefined }],
  ])('refuses %s', (_label, bad) => {
    expect(() => parseTabSnapshot({ now: 'x', tab: { id: 't1', openedAt: 'x', orders: [bad] } })).toThrow()
  })

  it('refuses a placed-order reply without a valid order number', () => {
    expect(placedOrderSchema.safeParse({ orderId: 'o1', orderNo: 0, status: 'placed', duplicate: false }).success).toBe(false)
    expect(placedOrderSchema.safeParse({ orderId: 'o1', status: 'placed', duplicate: false }).success).toBe(false)
  })

  it('refuses a placed-order reply without the duplicate flag', () => {
    expect(placedOrderSchema.safeParse({ orderId: 'o1', status: 'placed' }).success).toBe(false)
  })

  it('refuses an open tab without its table label', () => {
    expect(() => parseOpenTabs([{ id: 't1', openedAt: 'x', orders: [order] }])).toThrow()
  })
})
