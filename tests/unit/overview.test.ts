import { describe, it, expect } from 'vitest'
import { parseOverview } from '@/lib/overview/schemas'
import { pushStatusLabel } from '@/lib/push/status'

const overview = {
  dayStart: '2026-11-28T18:00:00+00:00',
  ordersToday: 2,
  ordersYesterday: 1,
  avgTicketToday: 12000,
  closedTabs: [
    {
      id: 't1',
      tableLabel: 'A1',
      openedAt: '2026-11-29T09:00:00+00:00',
      closedAt: '2026-11-29T10:00:00+00:00',
      rounds: 2,
      orderNos: [4, 5],
      total: 12000,
      paid: true,
      items: 'Kacchi (2), +1 more',
    },
  ],
  revenueToday: 12000,
  paidTabsToday: 1,
  unpaidTabsToday: 1,
  openTabs: 1,
  calls: [
    {
      id: 'c1',
      tableLabel: 'T1',
      type: 'waiter',
      status: 'open',
      createdAt: '2026-11-29T10:00:00+00:00',
      claimedAt: null,
      claimedBy: null,
      claimedByName: null,
      escalatedAt: '2026-11-29T10:02:00+00:00',
      escalationCount: 1,
    },
  ],
  staff: [{ id: 's1', name: 'Wasi', role: 'waiter', onShift: true, pushDevices: 1, lastPushAt: null }],
}

describe('parseOverview', () => {
  it('reads get_today_overview()', () => {
    const parsed = parseOverview(overview)
    expect(parsed.revenueToday).toBe(12000)
    expect(parsed.closedTabs[0]).toMatchObject({ tableLabel: 'A1', orderNos: [4, 5], paid: true })
    expect(parsed.calls[0].escalationCount).toBe(1)
    expect(parsed.staff[0]).toMatchObject({ name: 'Wasi', onShift: true, pushDevices: 1 })
  })

  it("reads a closed tab's bill number (null when it had no bill)", () => {
    const withBill = { ...overview.closedTabs[0], billNo: 7 }
    const noBill = { ...overview.closedTabs[0], id: 't2', paid: false, billNo: null }
    const parsed = parseOverview({ ...overview, closedTabs: [withBill, noBill] })
    expect(parsed.closedTabs.map((tab) => tab.billNo)).toEqual([7, null])
  })

  it('refuses revenue that is not whole poisha', () => {
    expect(() => parseOverview({ ...overview, revenueToday: 1.5 })).toThrow()
  })

  it('reads customerInsights for repeat guest tracking', () => {
    const parsed = parseOverview({
      ...overview,
      customerInsights: { guestsToday: 5, returningToday: 2, uniqueGuests30d: 18, repeatGuests30d: 7, repeatRatePct: 39 },
    })
    expect(parsed.customerInsights).toEqual({
      guestsToday: 5,
      returningToday: 2,
      uniqueGuests30d: 18,
      repeatGuests30d: 7,
      repeatRatePct: 39,
    })
  })
})

describe('pushStatusLabel', () => {
  it.each([
    [0, 'Not enabled'],
    [1, 'On (1 phone)'],
    [3, 'On (3 phones)'],
  ])('%i → %s', (devices, label) => {
    expect(pushStatusLabel(devices)).toBe(label)
  })
})
