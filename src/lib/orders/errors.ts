import type { BuiltLine, LineProblem } from './build'
import type { TabSnapshot } from './schemas'

export type PlaceOrderError = 'invalid' | 'inactive' | 'paused' | 'lines' | 'too_soon' | 'rate_limited' | 'failed'

export type PlaceOrderResult =
  | { ok: true; orderId: string }
  | { ok: false; error: PlaceOrderError; problems?: LineProblem[] }

export type FetchTabResult = { ok: true; snapshot: TabSnapshot } | { ok: false }

/** A failed RPC as Supabase reports it (PostgrestError). */
type DbError = { code?: string; message: string; details?: string | null }

// place_order() raises these messages (see 20261128000110_ordering_rpcs.sql).
const PLACE_ORDER_ERRORS: Record<string, PlaceOrderError> = {
  table_inactive: 'inactive',
  ordering_paused: 'paused',
  too_soon: 'too_soon',
  rate_limited: 'rate_limited',
  invalid_lines: 'invalid',
  request_conflict: 'invalid',
}

/** place_order()'s refusals → what the customer is told. Null for anything unexpected (log it). */
export function placeOrderRpcFailure(
  error: DbError,
  lines: BuiltLine[],
): { error: PlaceOrderError; problems?: LineProblem[] } | null {
  if (error.message === 'item_unavailable') {
    // Sold out (or moved) between reading the menu and placing: the detail is the dish id.
    const problems: LineProblem[] = lines
      .filter((line) => line.payload.itemId === error.details)
      .map((line) => ({ key: line.key, itemId: line.payload.itemId, reason: 'unavailable' }))
    return problems.length > 0 ? { error: 'lines', problems } : null
  }
  return Object.hasOwn(PLACE_ORDER_ERRORS, error.message) ? { error: PLACE_ORDER_ERRORS[error.message] } : null
}

// The staff RPCs raise these messages.
const STAFF_ERRORS: Record<string, string> = {
  order_not_found: 'Order not found. It may have been removed.',
  tab_not_found: 'Table not found. It may already be closed.',
  item_not_found: 'Dish not found. It may have been deleted.',
  not_allowed: "Your role can't do that.",
  wrong_status: 'Someone already updated this order. The board now shows its latest state.',
  tab_not_open: 'This table is already closed.',
  tab_has_active_orders: 'Serve or reject every order before closing the table.',
  invalid_eta: 'Wait time must be 1–180 whole minutes',
  invalid_reason: 'Enter a reason of up to 140 characters',
  invalid_availability: 'Choose sold out or back in stock',
}

/** A staff RPC error → a message for the screen. Null for anything unexpected (log it with fail()). */
export function staffOrderError(error: { code?: string; message: string }): string | null {
  return Object.hasOwn(STAFF_ERRORS, error.message) ? STAFF_ERRORS[error.message] : null
}
