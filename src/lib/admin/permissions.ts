import { OWNER_ONLY_MESSAGE } from './errors'

export { OWNER_ONLY_MESSAGE }

export const ADMIN_ROLES = ['owner', 'support'] as const
export type AdminRole = (typeof ADMIN_ROLES)[number]

export const ADMIN_ROLE_LABEL: Record<AdminRole, string> = {
  owner: 'Owner admin',
  support: 'Support admin',
}

/** Everything an admin can do to an account or the platform (each writes admin_audit_log). */
export const ADMIN_ACTIONS = [
  'create_restaurant',
  'open_account',
  'change_status',
  'delete_restaurant',
  'edit_profile',
  'change_owner_email',
  'send_owner_password_reset',
  'reset_staff_password',
  'set_staff_active',
  'release_number',
  'sign_out_restaurant',
  'set_limits',
  'set_features',
  'manage_subscription',
  'set_plans',
  'add_note',
  'update_settings',
  'sweep_storage',
] as const
export type AdminAction = (typeof ADMIN_ACTIONS)[number]

/** What support admins may do; everything else is for owner admins. The admin RPCs enforce the same split. */
export const SUPPORT_ACTIONS: readonly AdminAction[] = ['send_owner_password_reset', 'reset_staff_password', 'add_note']

export function can(role: AdminRole, action: AdminAction): boolean {
  return role === 'owner' || SUPPORT_ACTIONS.includes(action)
}
