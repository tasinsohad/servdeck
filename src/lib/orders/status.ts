import type { OpenTab, OrderStatus, TabOrder, TabSnapshot } from './schemas'

/** The customer's step bar. Orders waiting for confirmation or rejected are not on it. */
export const PROGRESS_STEPS = ['placed', 'accepted', 'ready', 'served'] as const

export function progressIndex(status: OrderStatus): number {
  return (PROGRESS_STEPS as readonly string[]).indexOf(status)
}

/** Orders that still need someone: a tab with any of these cannot be closed. */
export const ACTIVE_STATUSES: readonly OrderStatus[] = ['pending_confirm', 'placed', 'accepted', 'ready']

/** The table bill so far: every round except rejected ones, in poisha. */
export function tabTotal(orders: Pick<TabOrder, 'status' | 'total'>[]): number {
  return orders.filter((order) => order.status !== 'rejected').reduce((sum, order) => sum + order.total, 0)
}

export function canCloseTab(orders: Pick<TabOrder, 'status'>[]): boolean {
  return orders.every((order) => !ACTIVE_STATUSES.includes(order.status))
}

/** Milliseconds until accepted_at + ETA, never negative. `now` is the server's clock as seen from here. */
export function remainingMs(acceptedAt: string, etaMinutes: number, now: number): number {
  return Math.max(0, Date.parse(acceptedAt) + etaMinutes * 60_000 - now)
}

/** 870000 → "14:30" (minutes can go past 59: "125:00"). Rounds up so it reaches 0:00 only at zero. */
export function formatCountdown(ms: number): string {
  const seconds = Math.ceil(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function elapsedMinutes(since: string, now: number): number {
  return Math.max(0, Math.floor((now - Date.parse(since)) / 60_000))
}

export const MIN_ETA = 1
export const MAX_ETA = 180
export const ETA_STEP = 5

export function clampEta(minutes: number): number {
  if (!Number.isFinite(minutes)) return MIN_ETA
  return Math.min(MAX_ETA, Math.max(MIN_ETA, Math.round(minutes)))
}

export type Ticket = TabOrder & { tableLabel: string }
export type KitchenColumns = { new: Ticket[]; preparing: Ticket[]; ready: Ticket[] }

/** The kitchen board. Orders waiting for a waiter's confirmation never reach the kitchen. */
export function kitchenColumns(tabs: OpenTab[]): KitchenColumns {
  const tickets: Ticket[] = tabs.flatMap((tab) => tab.orders.map((order) => ({ ...order, tableLabel: tab.tableLabel })))
  const oldestFirst = (a: Ticket, b: Ticket) => Date.parse(a.placedAt) - Date.parse(b.placedAt)
  return {
    new: tickets.filter((ticket) => ticket.status === 'placed').sort(oldestFirst),
    preparing: tickets.filter((ticket) => ticket.status === 'accepted').sort(oldestFirst),
    ready: tickets.filter((ticket) => ticket.status === 'ready').sort(oldestFirst),
  }
}

/** Ids not seen before. The first load (seen = null) has nothing new, so opening the board stays quiet. */
export function newArrivals(seen: ReadonlySet<string> | null, ids: string[]): string[] {
  if (!seen) return []
  return ids.filter((id) => !seen.has(id))
}

export const STAFF_STATUS_LABEL: Record<OrderStatus, string> = {
  pending_confirm: 'Waiting for confirmation',
  placed: 'New',
  accepted: 'Preparing',
  ready: 'Ready',
  served: 'Served',
  rejected: 'Rejected',
}

/** The customer's My table state. offsetMs = server clock − this device's clock. */
export type TabViewState = { snapshot: TabSnapshot; offsetMs: number; settled: boolean }

/** Applies a polled snapshot; the bill is "settled" when the tab being shown closes, until a new one opens. */
export function applySnapshot(prev: TabViewState, next: TabSnapshot, receivedAt: number): TabViewState {
  const settled = next.tab === null && (prev.settled || prev.snapshot.tab !== null)
  return { snapshot: next, offsetMs: Date.parse(next.now) - receivedAt, settled }
}
