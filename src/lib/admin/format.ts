import type { AdminRole } from './permissions'
import type { AttentionItem, LimitKind, Plan, RestaurantStatus } from './schemas'

// How admin screens show things. Pure functions; safe in server and client components.

const DHAKA_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Dhaka',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const DHAKA_DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', year: 'numeric' })
const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })

/** "30 Nov 2026, 14:05" (or "30 Nov 2026") in Dhaka time; "—" when there is no time. */
export function formatDhaka(iso: string | null, withTime = true): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return (withTime ? DHAKA_TIME : DHAKA_DATE).format(date)
}

/** A calendar day from the overview ("2026-11-03") → "3 Nov". */
export function formatDay(day: string): string {
  return DAY.format(new Date(`${day}T00:00:00Z`))
}

/** +8801712345678 → "01712-•••678": enough to recognise a number on a call, not to copy it. */
export function maskPhone(e164: string | null): string {
  if (!e164) return '—'
  const local = e164.replace(/^\+88/, '')
  return `${local.slice(0, 5)}-•••${local.slice(-3)}`
}

/** +8801712345678 → "+880*******678": the audit log keeps only the last 3 digits. */
export function maskPhoneForAudit(e164: string): string {
  const digits = e164.length
  if (digits <= 7) return '*'.repeat(digits)
  return `${e164.slice(0, 4)}${'*'.repeat(digits - 7)}${e164.slice(-3)}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1048576) return `${Math.ceil(bytes / 1024)} KB`
  return `${(bytes / 1048576).toFixed(1)} MB`
}

/** Average paid order in whole poisha (0 when nothing was paid). */
export function averageOrder(gmv: number, paidOrders: number): number {
  return paidOrders > 0 ? Math.round(gmv / paidOrders) : 0
}

export const LIMIT_LABEL: Record<LimitKind, string> = {
  tables: 'Tables',
  staff: 'Staff',
  dishes: 'Dishes',
  storage: 'Photo storage',
}

export const ATTENTION_CHIP: Record<AttentionItem['reason'], string> = {
  unanswered_calls: 'Calls waiting',
  near_limit: 'Near limit',
  no_menu: 'No menu',
  no_tables: 'No tables',
}

export function attentionText(item: AttentionItem): string {
  switch (item.reason) {
    case 'unanswered_calls': {
      const n = item.used ?? 0
      return `${n} escalated help call${n === 1 ? '' : 's'} waiting`
    }
    case 'near_limit': {
      const kind = item.limit ?? 'tables'
      const used = item.used ?? 0
      const max = item.max ?? 0
      return kind === 'storage'
        ? `${LIMIT_LABEL.storage}: ${formatBytes(used)} of ${formatBytes(max)}`
        : `${LIMIT_LABEL[kind]}: ${used} of ${max}`
    }
    case 'no_menu':
      return 'No dishes yet, a day after sign-up'
    case 'no_tables':
      return 'No tables yet, a day after sign-up'
  }
}

export const STATUS_LABEL: Record<RestaurantStatus, string> = { active: 'Active', suspended: 'Suspended', closed: 'Closed' }
export const STATUS_CHIP_CLASS: Record<RestaurantStatus, string> = {
  active: 'bg-brand-tint text-brand-strong',
  suspended: 'bg-amber-50 text-amber-800',
  closed: 'bg-red-50 text-red-700',
}
export const PLAN_LABEL: Record<Plan, string> = {
  trial: 'Trial',
  starter: 'Starter',
  standard: 'Standard',
  pro: 'Pro',
  custom: 'Custom',
  free: 'Free (old)',
}

export const AUDIT_ACTION_LABEL: Record<string, string> = {
  login: 'Logged in',
  login_failed: 'Failed login',
  logout_everywhere: 'Logged out everywhere',
  restaurant_created: 'Created restaurant',
  account_access_started: 'Opened the restaurant’s account',
  account_access_ended: 'Left the restaurant’s account',
  restaurant_suspended: 'Suspended restaurant',
  restaurant_reactivated: 'Reactivated restaurant',
  restaurant_closed: 'Closed account',
  restaurant_reopened: 'Reopened account',
  restaurant_profile_updated: 'Edited profile',
  restaurant_limits_updated: 'Changed plan and limits',
  restaurant_features_updated: 'Changed feature switches',
  note_added: 'Added a note',
  staff_deactivated: 'Deactivated staff',
  staff_reactivated: 'Reactivated staff',
  staff_password_reset: 'Reset a staff password',
  staff_login_released: 'Released a mobile number',
  owner_password_reset_sent: 'Sent owner password reset',
  owner_email_changed: 'Changed owner email',
  restaurant_sessions_revoked: 'Signed out all users',
  user_sessions_revoked: 'Signed out a login',
  restaurant_delete_started: 'Started deleting restaurant',
  restaurant_deleted: 'Deleted restaurant',
  settings_updated: 'Changed platform settings',
  storage_swept: 'Removed orphan files',
  ai_settings_updated: 'Changed AI menu import settings',
  ai_key_saved: 'Saved the AI API key',
  ai_key_removed: 'Removed the AI API key',
  subscription_trial_started: 'Started or updated trial',
  subscription_plan_assigned: 'Assigned subscription plan',
  subscription_extended: 'Extended subscription',
  subscription_ended: 'Ended subscription today',
  subscription_payment_recorded: 'Recorded subscription payment',
  subscription_payment_corrected: 'Corrected subscription payment',
  plan_preset_updated: 'Updated plan preset',
  subscription_settings_updated: 'Changed subscription settings',
}

export function auditActionLabel(action: string): string {
  return Object.hasOwn(AUDIT_ACTION_LABEL, action) ? AUDIT_ACTION_LABEL[action] : action.replaceAll('_', ' ')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function show(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

/** Audit fields only owner admins may read (the AI key's last 4 characters, ai_settings_audit()). */
const OWNER_ONLY_AUDIT_FIELDS = ['keyLast4'] as const
export const REDACTED = 'hidden'

/**
 * An audit row's before/after as this admin may see it: for support admins, owner-only fields that hold a value
 * become "hidden" (so a change still shows, but never the value). Used by the audit page and its CSV export.
 */
export function auditValueForRole(value: unknown, role: AdminRole): unknown {
  if (role === 'owner' || !isRecord(value)) return value
  const copy: Record<string, unknown> = { ...value }
  for (const field of OWNER_ONLY_AUDIT_FIELDS) {
    if (copy[field] !== undefined && copy[field] !== null) copy[field] = REDACTED
  }
  return copy
}

/** "status: active → suspended; plan: free → pro" — only the keys that changed; one-sided values are listed. */
export function describeChange(before: unknown, after: unknown): string {
  const b = isRecord(before) ? before : {}
  const a = isRecord(after) ? after : {}
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])]
  return keys
    .filter((key) => JSON.stringify(b[key]) !== JSON.stringify(a[key]))
    .map((key) =>
      key in b && key in a ? `${key}: ${show(b[key])} → ${show(a[key])}` : `${key}: ${show(key in a ? a[key] : b[key])}`,
    )
    .join('; ')
}
