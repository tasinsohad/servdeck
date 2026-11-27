'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { adminFor, requestIp } from '@/lib/admin/auth'
import { adminRpcFailure } from '@/lib/admin/errors'
import {
  checkbox,
  deleteFormSchema,
  featuresFormSchema,
  limitFields,
  limitsFormSchema,
  noteFormSchema,
  profileFormSchema,
  reasonSchema,
} from '@/lib/admin/forms'
import { deletePlanSchema, RESTAURANT_STATUSES, type RestaurantStatus } from '@/lib/admin/schemas'
import { removeStorageObjects } from '@/lib/admin/storage'
import { fail, parseId } from '@/lib/actions'
import { firstIssue, formFields, formValues, type FormState } from '@/lib/forms'

const NOT_FOUND = 'Restaurant not found. It may have been deleted.'

const STATUS_DONE: Record<RestaurantStatus, string> = {
  active: 'Restaurant is active again.',
  suspended: 'Restaurant suspended.',
  closed: 'Account closed.',
}

/** Every admin screen that shows this restaurant. */
function refresh(restaurantId: string) {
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
  if (!files.ok) return { error: 'Some of its photos could not be removed. Nothing else was deleted yet; try again.' }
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
