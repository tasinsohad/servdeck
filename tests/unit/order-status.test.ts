import { describe, it, expect } from 'vitest'
import {
  applySnapshot,
  canCloseTab,
  clampEta,
  elapsedMinutes,
  formatCountdown,
  kitchenColumns,
  newArrivals,
  progressIndex,
  remainingMs,
  tabTotal,
  type TabViewState,
} from '@/lib/orders/status'
import type { OpenTab, OrderStatus, TabOrder, TabSnapshot } from '@/lib/orders/schemas'

function order(overrides: Partial<TabOrder> = {}): TabOrder {
  return {
    id: 'o1',
    roundNo: 1,
    status: 'placed',
    total: 12000,
    placedAt: '2026-11-28T10:00:00.000Z',
    acceptedAt: null,
    etaMinutes: null,
    readyAt: null,
    servedAt: null,
    rejectReason: null,
    items: [],
    ...overrides,
  }
}

describe('progressIndex', () => {
  it.each([
    ['placed', 0],
    ['accepted', 1],
    ['ready', 2],
    ['served', 3],
    ['pending_confirm', -1],
    ['rejected', -1],
  ] as const)('%s → %i', (status, index) => {
    expect(progressIndex(status)).toBe(index)
  })
})

describe('tabTotal', () => {
  it('adds every round except rejected ones', () => {
    const orders = [order({ total: 64000, status: 'served' }), order({ total: 12000, status: 'rejected' }), order({ total: 18000 })]
    expect(tabTotal(orders)).toBe(82000)
  })
})

describe('canCloseTab', () => {
  it.each<[OrderStatus[], boolean]>([
    [['served', 'rejected'], true],
    [[], true],
    [['served', 'ready'], false],
    [['pending_confirm'], false],
    [['placed'], false],
    [['accepted'], false],
  ])('%j → %s', (statuses, closable) => {
    expect(canCloseTab(statuses.map((status) => order({ status })))).toBe(closable)
  })
})

describe('remainingMs', () => {
  it('counts down from acceptance', () => {
    expect(remainingMs('2026-11-28T10:00:00.000Z', 20, Date.parse('2026-11-28T10:05:30.000Z'))).toBe(14.5 * 60_000)
  })

  it('never goes below zero', () => {
    expect(remainingMs('2026-11-28T10:00:00.000Z', 20, Date.parse('2026-11-28T11:00:00.000Z'))).toBe(0)
  })

  it('reads Postgres timestamps with microseconds', () => {
    expect(remainingMs('2026-11-28T10:00:00.123456+00:00', 1, Date.parse('2026-11-28T10:00:00.123Z'))).toBe(60_000)
  })
})

describe('formatCountdown', () => {
  it.each([
    [14.5 * 60_000, '14:30'],
    [59_001, '1:00'],
    [1_000, '0:01'],
    [125 * 60_000, '125:00'],
  ])('%i ms → %s', (ms, text) => {
    expect(formatCountdown(ms)).toBe(text)
  })
})

describe('elapsedMinutes', () => {
  it('counts whole minutes and never goes negative', () => {
    expect(elapsedMinutes('2026-11-28T10:00:00.000Z', Date.parse('2026-11-28T10:07:59.000Z'))).toBe(7)
    expect(elapsedMinutes('2026-11-28T10:00:00.000Z', Date.parse('2026-11-28T09:59:00.000Z'))).toBe(0)
  })
})

describe('clampEta', () => {
  it.each([
    [15, 15],
    [0, 1],
    [-4, 1],
    [200, 180],
    [12.6, 13],
    [Number.NaN, 1],
  ])('%d → %d', (minutes, clamped) => {
    expect(clampEta(minutes)).toBe(clamped)
  })
})

describe('kitchenColumns', () => {
  it('sorts live orders into New, Preparing and Ready, oldest first, and leaves the rest out', () => {
    const tabs: OpenTab[] = [
      {
        id: 't1',
        tableLabel: 'T1',
        openedAt: '2026-11-28T09:50:00.000Z',
        orders: [
          order({ id: 'a', status: 'served' }),
          order({ id: 'b', roundNo: 2, placedAt: '2026-11-28T10:05:00.000Z' }),
        ],
      },
      {
        id: 't2',
        tableLabel: 'T2',
        openedAt: '2026-11-28T09:55:00.000Z',
        orders: [
          order({ id: 'c', placedAt: '2026-11-28T10:01:00.000Z' }),
          order({ id: 'd', roundNo: 2, status: 'accepted' }),
          order({ id: 'e', roundNo: 3, status: 'ready' }),
          order({ id: 'f', roundNo: 4, status: 'pending_confirm' }),
          order({ id: 'g', roundNo: 5, status: 'rejected', rejectReason: 'Sold out' }),
        ],
      },
    ]
    const columns = kitchenColumns(tabs)
    expect(columns.new.map((ticket) => `${ticket.tableLabel}/${ticket.id}`)).toEqual(['T2/c', 'T1/b'])
    expect(columns.preparing.map((ticket) => ticket.id)).toEqual(['d'])
    expect(columns.ready.map((ticket) => ticket.id)).toEqual(['e'])
  })
})

describe('newArrivals', () => {
  it('treats the first load as nothing new', () => {
    expect(newArrivals(null, ['a', 'b'])).toEqual([])
  })

  it('returns the ids not seen before', () => {
    expect(newArrivals(new Set(['a']), ['a', 'b', 'c'])).toEqual(['b', 'c'])
  })
})

describe('applySnapshot', () => {
  const tab = (id: string): TabSnapshot['tab'] => ({ id, openedAt: '2026-11-28T10:00:00.000Z', orders: [order()] })
  const snapshot = (now: string, current: TabSnapshot['tab']): TabSnapshot => ({ now, tab: current })
  const NOW = '2026-11-28T10:00:05.000Z'

  it('records how far the server clock is ahead of this device', () => {
    const start: TabViewState = { snapshot: snapshot('2026-11-28T10:00:00.000Z', null), offsetMs: 0, settled: false }
    const next = applySnapshot(start, snapshot(NOW, tab('t1')), Date.parse('2026-11-28T10:00:03.000Z'))
    expect(next.offsetMs).toBe(2000)
    expect(next.settled).toBe(false)
    expect(next.snapshot.tab?.id).toBe('t1')
  })

  it('marks the bill settled when the open tab closes', () => {
    const open: TabViewState = { snapshot: snapshot(NOW, tab('t1')), offsetMs: 0, settled: false }
    expect(applySnapshot(open, snapshot(NOW, null), Date.parse(NOW)).settled).toBe(true)
  })

  it('stays settled until a new tab opens', () => {
    const settled: TabViewState = { snapshot: snapshot(NOW, null), offsetMs: 0, settled: true }
    expect(applySnapshot(settled, snapshot(NOW, null), Date.parse(NOW)).settled).toBe(true)
    expect(applySnapshot(settled, snapshot(NOW, tab('t2')), Date.parse(NOW)).settled).toBe(false)
  })
})
