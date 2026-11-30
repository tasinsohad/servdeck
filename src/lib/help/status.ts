import type { CustomerCall, HelpStatus, StaffCall } from './schemas'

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
  const unpolledSent = sent.filter((call) => !known.has(call.id))
  if (unpolledSent.length === 0) return polled
  const freshOpenTypes = new Set(unpolledSent.filter((c) => c.status === 'open').map((c) => c.type))
  const visiblePolled = polled.filter(
    (call) => !(call.status === 'claimed' && freshOpenTypes.has(call.type)),
  )
  return [...visiblePolled, ...unpolledSent]
}

/** Staff list order: open calls first (escalated ones before the rest), then claimed ones; oldest first. */
export function sortStaffCalls<T extends StaffCall>(calls: T[]): T[] {
  const rank = (call: StaffCall) => (call.status === 'open' ? 0 : 1)
  return [...calls].sort(
    (a, b) => rank(a) - rank(b) || b.escalationCount - a.escalationCount || oldestFirst(a, b),
  )
}

/** Keys that are new whenever a call needs attention: a new open call, or another escalation of one. */
export function callChimeKeys(calls: StaffCall[]): string[] {
  return calls.filter((call) => call.status === 'open').map((call) => `${call.id}:${call.escalationCount}`)
}
