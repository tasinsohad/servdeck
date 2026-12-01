import type { CustomerCall } from './schemas'

export type CallHelpError = 'invalid' | 'inactive' | 'locked' | 'too_soon' | 'rate_limited' | 'failed'

export type CallHelpResult = { ok: true; call: CustomerCall } | { ok: false; error: CallHelpError }

// call_help() raises these messages (see 20261129000110_help_call_rpcs.sql and 20261210000100_table_visit_lock_and_repeat_guests.sql).
const CALL_HELP_ERRORS: Record<string, CallHelpError> = {
  invalid_type: 'invalid',
  table_inactive: 'inactive',
  visit_locked: 'locked',
  help_too_soon: 'too_soon',
  help_rate_limited: 'rate_limited',
}

/** call_help()'s refusals → what the customer is told. Null for anything unexpected (log it). */
export function callHelpRpcFailure(error: { message: string }): CallHelpError | null {
  return Object.hasOwn(CALL_HELP_ERRORS, error.message) ? CALL_HELP_ERRORS[error.message] : null
}
