import { first, type SearchParams } from './query'
import type { CompareRow } from './subscription-schemas'

export const COMPARE_SORTS = ['revenue', 'orders', 'bills', 'activeDays', 'lastActivity', 'ends', 'name'] as const
export type CompareSort = (typeof COMPARE_SORTS)[number]

export const COMPARE_SORT_LABEL: Record<CompareSort, string> = {
  revenue: 'Highest revenue',
  orders: 'Most orders',
  bills: 'Most bills',
  activeDays: 'Most active days',
  lastActivity: 'Recent activity',
  ends: 'Subscription ending soonest',
  name: 'Name (A–Z)',
}

export function parseCompareSort(params: SearchParams): CompareSort {
  const raw = first(params.sort)
  return (COMPARE_SORTS as readonly string[]).includes(raw) ? (raw as CompareSort) : 'revenue'
}

export function sortCompareRows(rows: readonly CompareRow[], sort: CompareSort): CompareRow[] {
  const copy = [...rows]
  copy.sort((a, b) => {
    switch (sort) {
      case 'revenue':
        return b.revenue - a.revenue || b.orders - a.orders || a.name.localeCompare(b.name)
      case 'orders':
        return b.orders - a.orders || b.revenue - a.revenue || a.name.localeCompare(b.name)
      case 'bills':
        return b.bills - a.bills || b.revenue - a.revenue || a.name.localeCompare(b.name)
      case 'activeDays':
        return b.activeDays - a.activeDays || b.revenue - a.revenue || a.name.localeCompare(b.name)
      case 'lastActivity':
        return b.lastActivityAt.localeCompare(a.lastActivityAt) || a.name.localeCompare(b.name)
      case 'ends':
        if (a.endsOn === null && b.endsOn === null) return a.name.localeCompare(b.name)
        if (a.endsOn === null) return 1
        if (b.endsOn === null) return -1
        return a.endsOn.localeCompare(b.endsOn) || a.name.localeCompare(b.name)
      case 'name':
        return a.name.localeCompare(b.name)
    }
  })
  return copy
}
