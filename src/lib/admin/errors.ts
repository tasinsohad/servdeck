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
  invalid_plan: 'Choose a plan.',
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
  invalid_days: 'Enter a trial length from 1 to 90 days.',
  invalid_subscription_note: 'Keep the note under 500 characters.',
  invalid_kind: 'Choose Paid or Complimentary.',
  invalid_price: 'Paid plans require a monthly price between ৳ 1 and ৳ 1,000,000.',
  invalid_length: 'Check the period length or end date (must be after the start and within 5 years).',
  invalid_start: 'The period can start today or the day after the current period ends.',
  invalid_payment: 'Check the payment amount, method, reference and date (today or earlier).',
  invalid_trial_days: 'Trial length for new sign-ups must be 1–90 days.',
  invalid_contact: 'Renewal phone, WhatsApp and bKash may use digits, +, spaces and - (up to 40 characters).',
  invalid_branding: 'Choose whether QR branding may be removed.',
  invalid_range: 'Choose a date range from 1 to 366 days.',
  invalid_subscription_filter: 'Unknown subscription filter.',
  period_overlap: 'That overlaps another subscription period.',
  no_period: 'This restaurant has no subscription period to extend yet.',
  no_current_period: 'There is no active subscription period covering today.',
  later_period_exists: 'Cannot end today while a later subscription period is already booked.',
  period_not_found: 'Subscription period not found.',
  owner_login_unusable: 'That login already belongs to a restaurant. Use another email.',
  admin_cannot_be_staff: "A Servdeck admin's email can't own a restaurant. Use another email.",
  access_restaurant_inactive: 'Reactivate this restaurant before opening its account.',
  access_no_owner: 'This restaurant has no owner login to open.',
  access_session_mismatch: "The owner's account could not be opened. Please try again.",
  payment_not_found: 'Subscription payment not found.',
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
