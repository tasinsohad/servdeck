import type { OpenTab, TabOrder } from './schemas'

export type ParcelState = 'empty' | 'waiting' | 'kitchen' | 'ready' | 'handed_over'

/** Where a parcel stands at the counter (rejected rounds left out). */
export function parcelState(tab: {
  orders: Pick<TabOrder, 'status'>[]
  parcel?: { handedOverAt: string | null } | null
}): ParcelState {
  if (tab.parcel?.handedOverAt) return 'handed_over'
  const live = tab.orders.filter((order) => order.status !== 'rejected')
  if (live.length === 0) return 'empty'
  if (live.some((order) => order.status === 'pending_confirm')) return 'waiting'
  if (live.some((order) => order.status === 'placed' || order.status === 'accepted')) return 'kitchen'
  return 'ready'
}

/** The Takeaway list on Live tables: ready parcels first, then oldest first. */
export function sortParcels(tabs: OpenTab[]): OpenTab[] {
  const rank = (tab: OpenTab) => (parcelState(tab) === 'ready' ? 0 : 1)
  return [...tabs].sort((a, b) => rank(a) - rank(b) || a.openedAt.localeCompare(b.openedAt) || a.id.localeCompare(b.id))
}
