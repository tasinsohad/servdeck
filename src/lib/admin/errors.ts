import { fail } from '@/lib/actions'

// The admin RPCs raise these messages (20261130000110…000160). Anything else is logged and shown generically.

type DbError = { code?: string; message: string; details?: string | null }

export const OWNER_ONLY_MESSAGE = 'Only an owner admin can do that.'

/** Shown when sign-in is locked (5 failures per email or 20 per address in 15 minutes); the same text whether or not the email exists. */
export const LOCKED_OUT_MESSAGE = 'Too many attempts. Try again in 15 minutes.'

const ADMIN_ERRORS: Record<string, string> = {
  not_admin: 'Your admin access has been removed. Log in again or ask an owner admin.',
  owner_only: OWNER_ONLY_MESSAGE,
  invalid_reason: 'Give a reason of at least 3 characters (up to 500).',
  restaurant_not_found: 'Restaurant not found. It may have been deleted.',
  invalid_status: "That status change isn't possible. Reopen a closed account before suspending it.",
  status_unchanged: 'The restaurant already has that status.',
  invalid_name: 'Restaurant name must be 1–120 characters.',
  invalid_slug: 'Web address: 3–60 lowercase letters or numbers, with single hyphens between words.',
  slug_taken: 'Another restaurant already uses that web address.',
  invalid_owner_name: 'Owner name must be 1–80 characters.',
  invalid_plan: 'Choose Free, Pro or Custom.',
  invalid_limits:
    'Limits must be whole numbers: tables 1–1000, staff 1–500, dishes 1–5000, storage 1–100000 MB, AI imports 0–1000.',
  invalid_features: 'Choose on or off for each switch.',
  invalid_note: 'Notes must be 1–2000 characters.',
  invalid_purpose: 'Unknown staff login action.',
  invalid_active: 'Choose deactivate or reactivate.',
  staff_not_found: 'Staff member not found. Their login may already have been released.',
  staff_is_owner: "The restaurant owner's account can't be changed here.",
  staff_unchanged: 'That staff member already has that status.',
  staff_has_no_phone: 'This account signs in with email, not a mobile number.',
  staff_still_active: 'Deactivate this staff member before releasing their number.',
  restaurant_not_closed: 'Close the account before deleting it.',
  restaurant_has_logins: "Delete the restaurant's staff logins first, then try again.",
  restaurant_has_admin: "A platform admin is listed as this restaurant's staff. Remove that login's staff link first.",
  restaurant_has_files: 'Its files are still being removed. Try again.',
  confirm_name_mismatch: "That doesn't match the restaurant's name. Type it exactly as shown.",
  invalid_settings: 'Choose on or off for sign-ups and the banner.',
  invalid_banner: 'Write the banner text (up to 280 characters) or turn the banner off.',
  invalid_ai_settings:
    'Check the AI settings: choose a provider, a model name up to 120 characters and an https base URL (a custom provider needs one).',
  invalid_ai_key: 'The API key must be 10–500 characters with no spaces.',
}

const LIMIT_NAMES: Record<string, string> = {
  limit_tables: 'active tables',
  limit_staff: 'active staff accounts',
  limit_dishes: 'dishes',
}

/** An admin RPC's refusal → a sentence for the admin. Null for anything unexpected (log it). */
export function adminRpcMessage(error: DbError): string | null {
  if (Object.hasOwn(ADMIN_ERRORS, error.message)) return ADMIN_ERRORS[error.message]
  if (Object.hasOwn(LIMIT_NAMES, error.message)) {
    const limit = Number(error.details)
    const allowed = Number.isInteger(limit) && limit > 0 ? String(limit) : 'no more'
    return `This restaurant's plan allows ${allowed} ${LIMIT_NAMES[error.message]}. Raise its limit first.`
  }
  return null
}

/** adminRpcMessage(), or log the error with fail() and return the generic message. */
export function adminRpcFailure(context: string, error: DbError): string {
  return adminRpcMessage(error) ?? fail(context, error)
}
