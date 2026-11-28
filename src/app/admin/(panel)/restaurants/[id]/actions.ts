'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { CUSTOMER_MENU_TAG, STAFF_SETTINGS_TAG, STAFF_TEAM_TAG, invalidateTag } from '@/lib/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { adminFor, requestIp } from '@/lib/admin/auth'
import { recordAdminAction } from '@/lib/admin/audit'
import { adminRpcFailure } from '@/lib/admin/errors'
import {
  checkbox,
  deleteFormSchema,
  featuresFormSchema,
  limitFields,
  limitsFormSchema,
  noteFormSchema,
  ownerEmailFormSchema,
  profileFormSchema,
  reasonSchema,
} from '@/lib/admin/forms'
import { maskPhoneForAudit } from '@/lib/admin/format'
import { deletePlanSchema, RESTAURANT_STATUSES, staffTargetSchema, type RestaurantStatus } from '@/lib/admin/schemas'
import { MENU_IMPORTS_BUCKET, removeStorageObjects } from '@/lib/admin/storage'
import { fail, parseId } from '@/lib/actions'
import { recoveryUrl } from '@/lib/auth/recovery'
import { firstIssue, formFields, formValues, type FormState } from '@/lib/forms'
import { formatBdMobile } from '@/lib/phone'
import { siteUrl } from '@/lib/site'
import { issueTempPassword } from '@/lib/staff/accounts'
import type { AdminFormState } from '../../admin-action-form'

const NOT_FOUND = 'Restaurant not found. It may have been deleted.'

const STATUS_DONE: Record<RestaurantStatus, string> = {
  active: 'Restaurant is active again.',
  suspended: 'Restaurant suspended.',
  closed: 'Account closed.',
}

/** Every admin screen that shows this restaurant. */
function refresh(restaurantId: string) {
  invalidateTag(CUSTOMER_MENU_TAG, STAFF_SETTINGS_TAG, STAFF_TEAM_TAG)
  revalidatePath(`/admin/restaurants/${restaurantId}`)
  revalidatePath('/admin/restaurants')
  revalidatePath('/admin')
}

// useActionState passes (prev, formData) after the bound arguments; prev is unused (and, coming before the used
// form argument, needs no lint exception).

export async function setRestaurantStatus(restaurantId: string, status: RestaurantStatus, _prev: FormState, form: FormData): Promise<FormState> {
  const gate = await adminFor('change_status')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id || !RESTAURANT_STATUSES.includes(status)) return { error: NOT_FOUND }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const { error } = await createAdminClient().rpc('admin_set_restaurant_status', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_status: status,
    p_reason: reason.data,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_set_restaurant_status', error), values: formValues(form) }
  refresh(id)
  return { message: STATUS_DONE[status] }
}

export async function updateRestaurantProfile(restaurantId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const gate = await adminFor('edit_profile')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const parsed = profileFormSchema.safeParse(formFields(form, ['name', 'slug', 'ownerName', 'reason']))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const { error } = await createAdminClient().rpc('admin_update_restaurant_profile', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_name: parsed.data.name,
    p_slug: parsed.data.slug,
    p_owner_name: parsed.data.ownerName,
    p_reason: parsed.data.reason,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_update_restaurant_profile', error), values: formValues(form) }
  refresh(id)
  return { message: 'Profile saved.' }
}

export async function setRestaurantLimits(restaurantId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const gate = await adminFor('set_limits')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const parsed = limitsFormSchema.safeParse({ plan: form.get('plan') ?? '', ...limitFields(form), reason: form.get('reason') ?? '' })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const l = parsed.data
  const { error } = await createAdminClient().rpc('admin_set_restaurant_limits', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_plan: l.plan,
    p_max_tables: l.maxTables,
    p_max_staff: l.maxStaff,
    p_max_dishes: l.maxDishes,
    p_storage_mb: l.storageMb,
    p_ai_imports_per_month: l.aiImportsPerMonth,
    p_reason: l.reason,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_set_restaurant_limits', error), values: formValues(form) }
  refresh(id)
  return { message: 'Plan and limits saved.' }
}

export async function setRestaurantFeatures(restaurantId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const gate = await adminFor('set_features')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const parsed = featuresFormSchema.safeParse({
    aiImportEnabled: checkbox(form, 'aiImportEnabled'),
    orderingLocked: checkbox(form, 'orderingLocked'),
    reason: form.get('reason') ?? '',
  })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const { error } = await createAdminClient().rpc('admin_set_restaurant_features', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_ai_import_enabled: parsed.data.aiImportEnabled,
    p_ordering_locked: parsed.data.orderingLocked,
    p_reason: parsed.data.reason,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_set_restaurant_features', error), values: formValues(form) }
  refresh(id)
  return { message: 'Feature switches saved.' }
}

export async function addNote(restaurantId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const gate = await adminFor('add_note')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const parsed = noteFormSchema.safeParse({ body: form.get('body') ?? '' })
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const { error } = await createAdminClient().rpc('admin_add_note', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_body: parsed.data.body,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_add_note', error), values: formValues(form) }
  revalidatePath(`/admin/restaurants/${id}`)
  return { message: 'Note added.' }
}

export async function signOutRestaurant(restaurantId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const gate = await adminFor('sign_out_restaurant')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const { data, error } = await createAdminClient().rpc('admin_sign_out_restaurant', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_reason: reason.data,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_sign_out_restaurant', error), values: formValues(form) }
  refresh(id)
  const sessions = typeof data === 'number' ? data : 0
  return { message: `Signed out ${sessions} session${sessions === 1 ? '' : 's'}.` }
}

/**
 * Delete permanently (closed accounts only, exact name typed): step 1 checks and logs, then the restaurant's files
 * and staff logins are removed through the Storage and Auth APIs, then step 2 deletes the restaurant (everything
 * else cascades). A failure part-way leaves a closed restaurant that can be deleted again.
 */
export async function deleteRestaurant(restaurantId: string, _prev: FormState, form: FormData): Promise<FormState> {
  const gate = await adminFor('delete_restaurant')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const parsed = deleteFormSchema.safeParse(formFields(form, ['confirmName', 'reason']))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const admin = createAdminClient()
  const ip = await requestIp()

  const { data, error } = await admin.rpc('admin_begin_restaurant_delete', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_confirm_name: parsed.data.confirmName,
    p_reason: parsed.data.reason,
    p_ip: ip,
  })
  if (error) return { error: adminRpcFailure('admin_begin_restaurant_delete', error), values: formValues(form) }
  const plan = deletePlanSchema.safeParse(data)
  if (!plan.success) return { error: fail('admin_begin_restaurant_delete', { message: 'unexpected result' }) }

  const files = await removeStorageObjects(admin, plan.data.objects)
  const importFiles = files.ok ? await removeStorageObjects(admin, plan.data.importObjects, MENU_IMPORTS_BUCKET) : files
  if (!files.ok || !importFiles.ok) {
    return { error: 'Some of its photos could not be removed. Nothing else was deleted yet; try again.' }
  }
  for (const userId of plan.data.userIds) {
    const { error: userError } = await admin.auth.admin.deleteUser(userId)
    if (userError && userError.code !== 'user_not_found') return { error: fail('deleteUser', userError) }
  }

  const { error: finishError } = await admin.rpc('admin_finish_restaurant_delete', {
    p_admin_id: gate.admin.userId,
    p_restaurant_id: id,
    p_reason: parsed.data.reason,
    p_ip: ip,
  })
  if (finishError) return { error: adminRpcFailure('admin_finish_restaurant_delete', finishError) }
  revalidatePath('/admin/restaurants')
  revalidatePath('/admin')
  redirect('/admin/restaurants?deleted=1')
}

const EMAIL_LIMIT = 'Supabase is limiting emails right now. Try again in a few minutes.'
const STAFF_NOT_FOUND = 'Staff member not found.'
const WRONG_RESTAURANT = 'That staff member does not belong to this restaurant.'

type AdminClient = ReturnType<typeof createAdminClient>

/** The owner's login and email (service role: the owner row and the Auth user). Null when there is none. */
async function ownerOf(admin: AdminClient, restaurantId: string): Promise<{ userId: string; name: string; email: string } | null> {
  const { data: owner, error } = await admin
    .from('staff')
    .select('user_id, name')
    .eq('restaurant_id', restaurantId)
    .eq('is_owner', true)
    .maybeSingle()
  if (error) {
    fail('read owner', error)
    return null
  }
  if (!owner) return null
  const { data, error: userError } = await admin.auth.admin.getUserById(owner.user_id)
  if (userError) {
    fail('getUserById', userError)
    return null
  }
  return data.user.email ? { userId: owner.user_id, name: owner.name, email: data.user.email } : null
}

/** Ends every session of a login after its credentials changed (audited by the RPC). Null on success, else a sentence. */
async function revokeSessions(admin: AdminClient, adminId: string, userId: string, reason: string, ip: string | null): Promise<string | null> {
  const { error } = await admin.rpc('admin_revoke_user_sessions', { p_admin_id: adminId, p_user_id: userId, p_reason: reason, p_ip: ip })
  return error ? adminRpcFailure('admin_revoke_user_sessions', error) : null
}

/** Any admin: Supabase emails the owner a link to /auth/recovery, where they choose a new password. */
export async function sendOwnerPasswordReset(restaurantId: string, _prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('send_owner_password_reset')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const admin = createAdminClient()
  const owner = await ownerOf(admin, id)
  if (!owner) return { error: 'This restaurant has no owner login with an email.' }
  const { error } = await admin.auth.resetPasswordForEmail(owner.email, { redirectTo: recoveryUrl(siteUrl(), '/app') })
  if (error) {
    return {
      error: error.code === 'over_email_send_rate_limit' ? EMAIL_LIMIT : fail('resetPasswordForEmail', error),
      values: formValues(form),
    }
  }
  const ip = await requestIp()
  const auditError = await recordAdminAction(
    gate.admin.userId,
    'owner_password_reset_sent',
    { restaurantId: id, targetUserId: owner.userId, targetLabel: owner.email, reason: reason.data },
    ip,
  )
  // The reset is usually asked for because someone else may hold the account: end its sessions too.
  const revokeError = await revokeSessions(admin, gate.admin.userId, owner.userId, reason.data, ip)
  revalidatePath(`/admin/restaurants/${id}`)
  if (auditError) return { error: `The email was sent, but the audit entry failed: ${auditError}` }
  if (revokeError) return { error: `The email was sent, but the old sessions could not be ended: ${revokeError}` }
  return { message: `Password-reset email sent to ${owner.email}.` }
}

/**
 * Owner admins: when the owner lost their inbox. Supabase's admin API switches the address at once and sends
 * nothing (generateLink('email_change_new') only returns a link), so a password-reset email to the new address is
 * the confirmation: it proves the address reaches the owner and lets them in.
 */
export async function changeOwnerEmail(restaurantId: string, _prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  const gate = await adminFor('change_owner_email')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  if (!id) return { error: NOT_FOUND }
  const parsed = ownerEmailFormSchema.safeParse(formFields(form, ['email', 'reason']))
  if (!parsed.success) return { error: firstIssue(parsed.error), values: formValues(form) }
  const admin = createAdminClient()
  const owner = await ownerOf(admin, id)
  if (!owner) return { error: 'This restaurant has no owner login with an email.' }
  if (parsed.data.email === owner.email.toLowerCase()) {
    return { error: "That is already the owner's email.", values: formValues(form) }
  }
  const { error } = await admin.auth.admin.updateUserById(owner.userId, { email: parsed.data.email, email_confirm: false })
  if (error) {
    const taken = error.code === 'email_exists' || error.code === 'user_already_exists'
    return { error: taken ? 'Another account already uses that email.' : fail('updateUserById', error), values: formValues(form) }
  }
  const { error: mailError } = await admin.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: recoveryUrl(siteUrl(), '/app'),
  })
  if (mailError) console.error('reset email to the new owner address failed', mailError.code, mailError.message)
  const ip = await requestIp()
  const revokeError = await revokeSessions(admin, gate.admin.userId, owner.userId, parsed.data.reason, ip)
  const auditError = await recordAdminAction(
    gate.admin.userId,
    'owner_email_changed',
    {
      restaurantId: id,
      targetUserId: owner.userId,
      targetLabel: owner.name,
      reason: parsed.data.reason,
      before: { email: owner.email },
      after: { email: parsed.data.email, resetEmailSent: !mailError },
    },
    ip,
  )
  revalidatePath(`/admin/restaurants/${id}`)
  if (auditError) return { error: `The email was changed, but the audit entry failed: ${auditError}` }
  if (revokeError) return { error: `The email was changed, but the old sessions could not be ended: ${revokeError}` }
  return {
    message: mailError
      ? `Email changed to ${parsed.data.email}. The confirmation email could not be sent; use "Send password-reset email".`
      : `Email changed to ${parsed.data.email}. A password-reset link was sent there.`,
  }
}

/** Any admin: a new temporary password for a staff login (shown once, never stored), changed by them at next login. */
export async function resetStaffPasswordAsAdmin(
  restaurantId: string,
  staffId: string,
  _prev: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  const gate = await adminFor('reset_staff_password')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  const sid = parseId(staffId)
  if (!id || !sid) return { error: STAFF_NOT_FOUND }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const admin = createAdminClient()
  const ip = await requestIp()
  const { data, error } = await admin.rpc('admin_staff_target', { p_admin_id: gate.admin.userId, p_staff_id: sid, p_purpose: 'password' })
  if (error) return { error: adminRpcFailure('admin_staff_target', error) }
  const target = staffTargetSchema.parse(data)
  if (target.restaurantId !== id) return { error: WRONG_RESTAURANT }
  // Flag first (forces a change at next login, ends the old sessions, writes the audit), then set the password:
  // a sign-in with the new password can then never beat the flag.
  const { error: flagError } = await admin.rpc('admin_flag_staff_password_reset', {
    p_admin_id: gate.admin.userId,
    p_staff_id: sid,
    p_reason: reason.data,
    p_ip: ip,
  })
  if (flagError) return { error: adminRpcFailure('admin_flag_staff_password_reset', flagError) }
  const issued = await issueTempPassword(admin, target.userId)
  if (!issued.ok) return { error: issued.error }
  revalidatePath(`/admin/restaurants/${id}`)
  return {
    message: `Password reset for ${target.name}. Give them this temporary password; they choose their own at next login.`,
    tempPassword: issued.tempPassword,
  }
}

/** Owner admins: the manager's deactivate/reactivate, for when the owner is unreachable. */
export async function setStaffActiveAsAdmin(
  restaurantId: string,
  staffId: string,
  active: boolean,
  _prev: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  const gate = await adminFor('set_staff_active')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  const sid = parseId(staffId)
  if (!id || !sid || typeof active !== 'boolean') return { error: STAFF_NOT_FOUND }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const admin = createAdminClient()
  // The RPC changes the row and only then reports its restaurant, so check the restaurant first.
  const { data: member, error: readError } = await admin.from('staff').select('restaurant_id').eq('id', sid).maybeSingle()
  if (readError) return { error: fail('read staff', readError) }
  if (!member) return { error: STAFF_NOT_FOUND }
  if (member.restaurant_id !== id) return { error: WRONG_RESTAURANT }
  const { data: changedIn, error } = await admin.rpc('admin_set_staff_active', {
    p_admin_id: gate.admin.userId,
    p_staff_id: sid,
    p_active: active,
    p_reason: reason.data,
    p_ip: await requestIp(),
  })
  if (error) return { error: adminRpcFailure('admin_set_staff_active', error), values: formValues(form) }
  refresh(typeof changedIn === 'string' ? changedIn : id)
  return {
    message: active ? 'Staff member reactivated. They can log in again.' : 'Staff member deactivated. They can no longer log in.',
  }
}

/**
 * Owner admins: free the mobile number of a deactivated account by deleting its login (staff logins can't change
 * their email in place — keep_staff_logins). The staff row goes with it; tabs they closed and calls they took keep
 * their history with closed_by / claimed_by set to null. admin_staff_target reopens their claimed calls first.
 */
export async function releaseStaffNumber(
  restaurantId: string,
  staffId: string,
  _prev: AdminFormState,
  form: FormData,
): Promise<AdminFormState> {
  const gate = await adminFor('release_number')
  if (!gate.ok) return { error: gate.error }
  const id = parseId(restaurantId)
  const sid = parseId(staffId)
  if (!id || !sid) return { error: STAFF_NOT_FOUND }
  const reason = reasonSchema.safeParse(form.get('reason') ?? '')
  if (!reason.success) return { error: firstIssue(reason.error), values: formValues(form) }
  const admin = createAdminClient()
  const ip = await requestIp()
  // admin_staff_target('release') reopens the member's claimed calls, so compare restaurants BEFORE calling it.
  const { data: member, error: readError } = await admin.from('staff').select('restaurant_id').eq('id', sid).maybeSingle()
  if (readError) return { error: fail('read staff', readError) }
  if (!member) return { error: STAFF_NOT_FOUND }
  if (member.restaurant_id !== id) return { error: WRONG_RESTAURANT }
  const { data, error } = await admin.rpc('admin_staff_target', { p_admin_id: gate.admin.userId, p_staff_id: sid, p_purpose: 'release' })
  if (error) return { error: adminRpcFailure('admin_staff_target', error), values: formValues(form) }
  const target = staffTargetSchema.parse(data)
  const { error: deleteError } = await admin.auth.admin.deleteUser(target.userId)
  if (deleteError && deleteError.code !== 'user_not_found') return { error: fail('deleteUser', deleteError) }
  const auditError = await recordAdminAction(
    gate.admin.userId,
    'staff_login_released',
    {
      restaurantId: target.restaurantId,
      targetUserId: target.userId,
      targetLabel: `${target.name} (${maskPhoneForAudit(target.phone)})`,
      reason: reason.data,
      before: { name: target.name, phone: maskPhoneForAudit(target.phone), role: target.role },
    },
    ip,
  )
  refresh(id)
  if (auditError) return { error: `The number was released, but the audit entry failed: ${auditError}` }
  return { message: `${formatBdMobile(target.phone)} can be used for a new account now.` }
}
