import { z } from 'zod'
import { tabOrderSchema, type OpenTab, type TabOrder } from './schemas'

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

export const parcelSnapshotSchema = z.object({
  now: z.string(),
  restaurant: z.object({
    name: z.string(),
    logoPath: z.string().nullable(),
  }),
  parcel: z.object({
    no: z.number().int().positive(),
    customerName: z.string(),
    status: z.enum(['open', 'closed']),
    paid: z.boolean(),
    handedOverAt: z.string().nullable(),
    openedAt: z.string(),
    orders: z.array(tabOrderSchema),
  }),
})

export type ParcelSnapshot = z.infer<typeof parcelSnapshotSchema>

export type ParcelStage = 'waiting' | 'placed' | 'preparing' | 'ready' | 'collected' | 'rejected'

/** get_parcel_by_token() → the guest's parcel snapshot, or null for an unknown/expired token. */
export function parseParcelSnapshot(data: unknown): ParcelSnapshot | null {
  if (data === null || data === undefined) return null
  return parcelSnapshotSchema.parse(data)
}

/** What the guest's parcel status page highlights. */
export function parcelStage(parcel: Pick<ParcelSnapshot['parcel'], 'status' | 'handedOverAt' | 'orders'>): ParcelStage {
  if (parcel.handedOverAt) return 'collected'
  const live = parcel.orders.filter((order) => order.status !== 'rejected')
  if (live.length === 0) return 'rejected'
  if (live.some((order) => order.status === 'pending_confirm')) return 'waiting'
  if (live.some((order) => order.status === 'accepted')) return 'preparing'
  if (live.some((order) => order.status === 'placed')) return 'placed'
  if (parcel.status === 'closed') return 'collected'
  return 'ready'
}
