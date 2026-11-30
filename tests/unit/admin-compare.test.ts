import { describe, it, expect } from 'vitest'
import { sortCompareRows } from '@/lib/admin/compare'
import { appUseRows } from '@/lib/admin/app-use'
import type { CompareRow } from '@/lib/admin/subscription-schemas'

const ROW_A: CompareRow = {
  id: '1',
  name: 'Alpha Diner',
  status: 'active',
  plan: 'standard',
  kind: 'paid',
  endsOn: '2026-12-20',
  phase: 'active',
  revenue: 50000,
  bills: 2,
  orders: 4,
  activeDays: 2,
  lastActivityAt: '2026-12-01T10:00:00Z',
  quiet: false,
}

const ROW_B: CompareRow = {
  id: '2',
  name: 'Beta Cafe',
  status: 'active',
  plan: 'trial',
  kind: 'trial',
  endsOn: '2026-12-10',
  phase: 'ending_soon',
  revenue: 120000,
  bills: 5,
  orders: 8,
  activeDays: 4,
  lastActivityAt: '2026-12-02T10:00:00Z',
  quiet: false,
}

describe('sortCompareRows', () => {
  it('sorts by revenue descending and endsOn ascending with nulls last', () => {
    expect(sortCompareRows([ROW_A, ROW_B], 'revenue').map((r) => r.name)).toEqual(['Beta Cafe', 'Alpha Diner'])
    expect(sortCompareRows([ROW_A, ROW_B], 'ends').map((r) => r.name)).toEqual(['Beta Cafe', 'Alpha Diner'])
    const noEnd: CompareRow = { ...ROW_A, id: '3', name: 'Zero Period', endsOn: null, phase: 'none' }
    expect(sortCompareRows([noEnd, ROW_A], 'ends').map((r) => r.name)).toEqual(['Alpha Diner', 'Zero Period'])
  })
})

describe('appUseRows', () => {
  it('formats wait time cleanly and handles null', () => {
    expect(
      appUseRows({
        daysActive: 3,
        helpCalls: 2,
        avgReceiveSeconds: 90,
        aiImports: 1,
        activeStaff: 4,
        lastOrderAt: null,
        staffSignIns: 5,
        guestVisits: 20,
        guestOrders: 12,
        prints: 8,
        printFailures: 1,
        errors: 0,
        lastActivityAt: null,
      }),
    ).toEqual([
      { label: 'Days active', value: '3' },
      { label: 'Active staff', value: '4' },
      { label: 'Staff sign-ins', value: '5' },
      { label: 'Guest visits', value: '20' },
      { label: 'Guest orders', value: '12' },
      { label: 'Help calls', value: '2' },
      { label: 'Average time to receive call', value: '1m 30s' },
      { label: 'Prints', value: '8 (1 failed)' },
      { label: 'Errors logged', value: '0' },
      { label: 'AI menu imports', value: '1' },
      { label: 'Last order', value: '—' },
      { label: 'Last activity', value: '—' },
    ])
  })
})
