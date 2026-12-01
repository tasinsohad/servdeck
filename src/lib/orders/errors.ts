import type { BuiltLine, LineProblem } from './build'
import type { TabSnapshot } from './schemas'

export type PlaceOrderError = 'invalid' | 'inactive' | 'paused' | 'locked' | 'lines' | 'too_soon' | 'rate_limited' | 'failed'

export type PlaceOrderResult =
  | { ok: true; orderId: string }
  | { ok: false; error: PlaceOrderError; problems?: LineProblem[] }

/** inactive: the code no longer works (table disabled, code regenerated, restaurant suspended); failed: the read failed. */
export type FetchTabResult = { ok: true; snapshot: TabSnapshot } | { ok: false; reason: 'inactive' | 'failed' }

/** A failed RPC as Supabase reports it (PostgrestError). */
type DbError = { code?: string; message: string; details?: string | null }

// place_order() raises these messages (see 20261128000110_ordering_rpcs.sql and 20261210000100_table_visit_lock_and_repeat_guests.sql).
const PLACE_ORDER_ERRORS: Record<string, PlaceOrderError> = {
  table_inactive: 'inactive',
  ordering_paused: 'paused',
  visit_locked: 'locked',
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
  if (error.message === 'item_unavailable' || error.message === 'item_options_changed') {
    // Sold out, moved, or its options changed between reading the menu and placing: the detail is the dish id.
    const reason = error.message === 'item_unavailable' ? 'unavailable' : 'options'
    const problems: LineProblem[] = lines
      .filter((line) => line.payload.itemId === error.details)
      .map((line) => ({ key: line.key, itemId: line.payload.itemId, reason }))
    return problems.length > 0 ? { error: 'lines', problems } : null
  }
  return Object.hasOwn(PLACE_ORDER_ERRORS, error.message) ? { error: PLACE_ORDER_ERRORS[error.message] } : null
}

export const TAB_NOT_FOUND = 'Table not found. It may already be closed.'
export const WALKOUT_REASON_MESSAGE = 'Enter a reason of 3 to 140 characters'

// The staff RPCs raise these messages.
const STAFF_ERRORS: Record<string, string> = {
  order_not_found: 'Order not found. It may have been removed.',
  tab_not_found: TAB_NOT_FOUND,
  item_not_found: 'Dish not found. It may have been deleted.',
  not_allowed: "Your role can't do that.",
  restaurant_inactive: "This restaurant's account is suspended. Ask the owner to contact Servdeck support.",
  wrong_status: 'Someone already updated this order. The board now shows its latest state.',
  tab_not_open: 'This table is already closed.',
  tab_has_active_orders: 'Serve or reject every order before closing the table.',
  tab_nothing_to_pay: 'Nothing to pay at this table. Use "Close without payment".',
  tab_has_payable_orders: 'This table has orders to pay. Use "Take payment".',
  invalid_eta: 'Wait time must be 1–180 whole minutes',
  invalid_reason: 'Enter a reason of up to 140 characters',
  invalid_walkout_reason: WALKOUT_REASON_MESSAGE,
  invalid_availability: 'Choose sold out or back in stock',
  call_not_found: 'Call not found. It may already be finished.',
  call_not_open: 'This call was already taken or finished.',
  call_not_claimed: 'Tap "I\'m on it" before marking the call done.',
  call_not_yours: 'Only the waiter on this call or a manager can mark it done.',
  call_finished: 'This call is already finished.',
  invalid_on_shift: 'Choose on shift or off shift.',
  table_inactive: 'This table is turned off. Turn it on in Tables to take its orders.',
  ordering_paused: 'Ordering is paused right now.',
  invalid_customer: "Enter the customer's name (up to 60 characters)",
  not_a_parcel: 'This is not a takeaway parcel.',
  parcel_not_ready: 'Hand it over once every round is ready.',
  parcel_paid: "This parcel is already paid, so its rounds can't be rejected.",
  invalid_subscription: "This phone's notification settings could not be saved. Try again.",
}

/** A staff RPC error → a message for the screen. Null for anything unexpected (log it with fail()). */
export function staffOrderError(error: { code?: string; message: string }): string | null {
  return Object.hasOwn(STAFF_ERRORS, error.message) ? STAFF_ERRORS[error.message] : null
}
