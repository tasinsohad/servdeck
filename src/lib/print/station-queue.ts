import type { Ticket } from '@/lib/orders/status'

/** Stations catch up on missed tickets placed within the last 30 minutes only. */
export const TICKET_WINDOW_MS = 30 * 60_000

/**
 * Unprinted orders in New or Preparing placed within the window, oldest first.
 * Orders waiting for confirmation aren't in these statuses until confirmed.
 */
export function ticketsToClaim(tickets: Ticket[], nowMs: number, windowMs: number = TICKET_WINDOW_MS): Ticket[] {
  return tickets
    .filter((ticket) => {
      if (ticket.status !== 'placed' && ticket.status !== 'accepted') return false
      if (ticket.ticketPrintedAt) return false
      const placedMs = Date.parse(ticket.placedAt)
      if (!Number.isFinite(placedMs)) return false
      return nowMs - placedMs < windowMs
    })
    .sort((a, b) => Date.parse(a.placedAt) - Date.parse(b.placedAt) || a.orderNo - b.orderNo || a.id.localeCompare(b.id))
}
