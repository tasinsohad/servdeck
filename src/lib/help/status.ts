import type { CustomerCall, HelpStatus } from './schemas'

const ACTIVE: readonly HelpStatus[] = ['open', 'claimed']

/** Still waiting for, or getting, a waiter. */
export function isActiveCall(call: Pick<CustomerCall, 'status'>): boolean {
  return ACTIVE.includes(call.status)
}

function timeOf(iso: string): number {
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : Infinity
}

/** Oldest first; an unparseable time sorts last; ties by id, so the order never flickers. */
export function oldestFirst<T extends { id: string; createdAt: string }>(a: T, b: T): number {
  const x = timeOf(a.createdAt)
  const y = timeOf(b.createdAt)
  if (x !== y) return x < y ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** The calls a customer is still waiting on (open or claimed), oldest first. */
export function activeCalls(calls: CustomerCall[]): CustomerCall[] {
  return calls.filter(isActiveCall).sort(oldestFirst)
}

/** Polled calls plus calls this page just sent that no poll has returned yet. The polled copy wins. */
export function mergeCalls(polled: CustomerCall[], sent: CustomerCall[]): CustomerCall[] {
  const known = new Set(polled.map((call) => call.id))
  return [...polled, ...sent.filter((call) => !known.has(call.id))]
}
