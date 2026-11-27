import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Json } from '@/lib/supabase/database.types'
import { adminRpcFailure } from './errors'

export type FailedLoginStage = 'password' | 'not_admin' | 'totp'

/** A failed admin login (best effort: a logging failure never changes what the visitor sees). */
export async function recordFailedLogin(email: string, stage: FailedLoginStage, ip: string | null): Promise<void> {
  const { error } = await createAdminClient().rpc('admin_record_failed_login', { p_email: email, p_stage: stage, p_ip: ip })
  if (error) console.error('admin_record_failed_login failed', error.code, error.message)
}

/**
 * Whether sign-in is locked for this email or address (the database rule: 5 failures in 15 minutes per email,
 * 20 per address). Fails closed: if the check cannot run, nobody gets another guess.
 */
export async function isLoginBlocked(email: string, ip: string | null): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc('admin_login_blocked', { p_email: email, p_ip: ip ?? undefined })
  if (error) {
    console.error('admin_login_blocked failed', error.code, error.message)
    return true
  }
  return data === true
}

/** adminId must come from the session (requireAdmin/adminFor), never from form data.
 * A finished admin login (authenticator code accepted): sets last_login_at and logs it. */
export async function recordLogin(adminId: string, ip: string | null): Promise<void> {
  const { error } = await createAdminClient().rpc('admin_record_login', { p_admin_id: adminId, p_ip: ip })
  if (error) console.error('admin_record_login failed', error.code, error.message)
}

/** Actions done through the Supabase Auth or Storage API, recorded after they succeeded. */
export type RecordedAction =
  | 'owner_password_reset_sent'
  | 'logout_everywhere'
  | 'owner_email_changed'
  | 'staff_login_released'
  | 'storage_swept'

export type AuditDetails = {
  restaurantId?: string
  targetUserId?: string
  targetLabel?: string
  reason?: string
  before?: Json
  after?: Json
}

/** adminId must come from the session (adminFor), never from form data. Writes the audit entry; returns a message for the admin if it could not be written, else null. */
export async function recordAdminAction(
  adminId: string,
  action: RecordedAction,
  details: AuditDetails,
  ip: string | null,
): Promise<string | null> {
  const { error } = await createAdminClient().rpc('admin_record', {
    p_admin_id: adminId,
    p_action: action,
    p_restaurant_id: details.restaurantId,
    p_target_user_id: details.targetUserId,
    p_target_label: details.targetLabel,
    p_reason: details.reason,
    p_before: details.before,
    p_after: details.after,
    p_ip: ip,
  })
  return error ? adminRpcFailure('admin_record', error) : null
}
