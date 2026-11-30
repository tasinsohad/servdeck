import { isActiveCall } from '@/lib/help/status'
import type { OpenTab, OrderStatus, Parcel, TabKind, TabOrder, TabSnapshot } from './schemas'

/** The customer's step bar. Orders waiting for confirmation or rejected are not on it. */
export const PROGRESS_STEPS = ['placed', 'accepted', 'ready', 'served'] as const

export function progressIndex(status: OrderStatus): number {
  return (PROGRESS_STEPS as readonly string[]).indexOf(status)
}

/** An order's number as people say it: 42 → "#42". */
export function formatOrderNo(orderNo: number): string {
  return `#${orderNo}`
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
  const ms = Date.parse(acceptedAt) + etaMinutes * 60_000 - now
  return Number.isFinite(ms) ? Math.max(0, ms) : 0
}

/** 870000 → "14:30" (minutes can go past 59: "125:00"). Rounds up so it reaches 0:00 only at zero. Non-finite or negative input shows "0:00". */
export function formatCountdown(ms: number): string {
  const seconds = Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / 1000) : 0
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function elapsedMinutes(since: string, now: number): number {
  const minutes = Math.floor((now - Date.parse(since)) / 60_000)
  return Number.isFinite(minutes) ? Math.max(0, minutes) : 0
}

export const MIN_ETA = 1
export const MAX_ETA = 180
export const ETA_STEP = 5

export function clampEta(minutes: number): number {
  if (!Number.isFinite(minutes)) return MIN_ETA
  return Math.min(MAX_ETA, Math.max(MIN_ETA, Math.round(minutes)))
}

export type Ticket = TabOrder & { tableLabel: string; kind?: TabKind; parcel?: Parcel | null }
export type KitchenColumns = { new: Ticket[]; preparing: Ticket[]; ready: Ticket[] }

/** The kitchen board. Orders waiting for a waiter's confirmation never reach the kitchen. */
export function kitchenColumns(tabs: OpenTab[]): KitchenColumns {
  const tickets: Ticket[] = tabs.flatMap((tab) =>
    tab.orders.map((order) => ({ ...order, tableLabel: tab.tableLabel, kind: tab.kind, parcel: tab.parcel })),
  )
  // An unparseable placedAt sorts last, deterministically (no NaN from Infinity - Infinity).
  const placedKey = (ticket: Ticket) => {
    const ms = Date.parse(ticket.placedAt)
    return Number.isFinite(ms) ? ms : Infinity
  }
  const oldestFirst = (a: Ticket, b: Ticket) => {
    const x = placedKey(a)
    const y = placedKey(b)
    return x === y ? 0 : x < y ? -1 : 1
  }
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

/** Applies a polled snapshot; the bill is "settled" when the tab being shown closes, until a new one opens. An unparseable server `now` keeps the previous offset. */
export function applySnapshot(prev: TabViewState, next: TabSnapshot, receivedAt: number): TabViewState {
  const settled = next.tab === null && (prev.settled || prev.snapshot.tab !== null)
  const serverMs = Date.parse(next.now)
  const offsetMs = Number.isFinite(serverMs)
    ? serverMs - receivedAt
    : Number.isFinite(prev.offsetMs)
      ? prev.offsetMs
      : 0
  return { snapshot: next, offsetMs, settled }
}

/** A round whose status changed between two polls (announced to screen readers on My table). */
export type StatusChange = { roundNo: number; status: OrderStatus }

/** Rounds of `next` whose status differs from the same round in `prev`. A round that just appeared is not a change. */
export function statusChanges(
  prev: Pick<TabOrder, 'id' | 'status'>[],
  next: Pick<TabOrder, 'id' | 'roundNo' | 'status'>[],
): StatusChange[] {
  const before = new Map(prev.map((order) => [order.id, order.status]))
  return next
    .filter((order) => before.has(order.id) && before.get(order.id) !== order.status)
    .map(({ roundNo, status }) => ({ roundNo, status }))
}

/** Customer polling: fast while an order or a help call is in progress, slower once everything is settled. */
export const BUSY_POLL_MS = 5000
export const IDLE_POLL_MS = 20_000

/**
 * Milliseconds until the next poll of the customer's tab, or null for "don't poll". Busy while an order is in
 * progress, a help call is open or claimed, or a call this page just sent has not come back from a poll yet;
 * otherwise idleMs (null on the menu page, which only polls for help calls).
 */
export function nextPollDelay(snapshot: TabSnapshot, pendingCalls: number, idleMs: number | null): number | null {
  const tab = snapshot.tab
  const busy =
    pendingCalls > 0 ||
    (tab !== null &&
      (tab.orders.some((order) => ACTIVE_STATUSES.includes(order.status)) || tab.calls.some(isActiveCall)))
  return busy ? BUSY_POLL_MS : idleMs
}

/** Something on the tab is to be paid for: any round that was not rejected. */
export function hasPayableOrders(orders: Pick<TabOrder, 'status'>[]): boolean {
  return orders.some((order) => order.status !== 'rejected')
}
