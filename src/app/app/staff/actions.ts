'use server'

import { revalidatePath } from 'next/cache'
import { STAFF_TEAM_TAG, invalidateTag } from '@/lib/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { newTempPassword } from '@/lib/codes'
import { issueTempPassword } from '@/lib/staff/accounts'
import { staffLoginEmail } from '@/lib/phone'
import { staffAccountSchema } from '@/lib/validation'
import { firstIssue, formValues, type FormState } from '@/lib/forms'
import { parseShiftTimePair } from '@/lib/staff/shift'
import { fail, parseId } from '@/lib/actions'
import { limitMessage } from '@/lib/limits'

export type CreateStaffState = FormState & { tempPassword?: string }
export type ResetState = FormState & { tempPassword?: string }

const NUMBER_TAKEN = 'This number already has a Servdeck account'

export async function createStaffAccount(_prev: CreateStaffState, form: FormData): Promise<CreateStaffState> {
  const manager = await requireStaff(['manager'])
  const parsed = staffAccountSchema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  const { name, phone, role } = parsed.data

  const tempPassword = newTempPassword()
  const admin = createAdminClient()
  const { data: created, error: authError } = await admin.auth.admin.createUser({
    email: staffLoginEmail(phone),
    password: tempPassword,
    email_confirm: true, // no email or SMS is ever sent for staff accounts
    user_metadata: { full_name: name },
    app_metadata: { servdeck_staff: true }, // lets the DB trigger allow this reserved login shape
  })
  if (authError) {
    const taken = authError.code === 'email_exists' || authError.code === 'user_already_exists'
    return { error: taken ? NUMBER_TAKEN : fail('createUser', authError) }
  }

  const { error: staffError } = await admin.from('staff').insert({
    restaurant_id: manager.restaurantId,
    user_id: created.user.id,
    name,
    role,
    phone,
    must_change_password: true,
  })
  if (staffError) {
    // don't leave an orphan login behind
    const { error: cleanupError } = await admin.auth.admin.deleteUser(created.user.id)
    if (cleanupError) {
      console.error('orphan auth user cleanup failed', created.user.id, cleanupError.code)
    }
    if (staffError.code === '23505') return { error: NUMBER_TAKEN }
    return { error: limitMessage(staffError) ?? fail('insert staff', staffError) }
  }

  invalidateTag(STAFF_TEAM_TAG)
  revalidatePath('/app/staff')
  return {
    message: `Account created for ${name}. Give them their mobile number and this temporary password; they will choose their own password when they first log in.`,
    tempPassword,
  }
}

// useActionState passes (prev, formData) after the bound staffId; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function resetStaffPassword(staffId: string, _prev: ResetState, _form: FormData): Promise<ResetState> {
  const manager = await requireStaff(['manager'])
  const id = parseId(staffId)
  if (!id) return { error: 'Staff member not found' }
  if (id === manager.staffId) return { error: 'You cannot reset your own password here' }

  // Read through the manager's own session: RLS proves this person is on their team.
  const supabase = await createClient()
  const { data: member, error } = await supabase
    .from('staff')
    .select('user_id, phone, is_owner')
    .eq('id', id)
    .eq('restaurant_id', manager.restaurantId)
    .maybeSingle()
  if (error) return { error: fail('read staff', error) }
  if (!member) return { error: 'Staff member not found' }
  if (member.is_owner) return { error: "The restaurant owner's password can't be reset here" }
  if (!member.phone) return { error: 'This account signs in with email and manages its own password' }

  const admin = createAdminClient()
  // Flag first so a sign-in with the new password can never beat the forced change.
  const { error: flagError } = await admin.from('staff').update({ must_change_password: true }).eq('id', id)
  if (flagError) return { error: fail('flag must_change_password', flagError) }
  const issued = await issueTempPassword(admin, member.user_id)
  if (!issued.ok) return { error: issued.error }
  // Whoever held the old password is signed out everywhere (the RPC checks this manager manages that member).
  const { error: revokeError } = await supabase.rpc('revoke_staff_sessions', { p_staff_id: id })
  if (revokeError) return { error: fail('revoke staff sessions', revokeError) }

  invalidateTag(STAFF_TEAM_TAG)
  revalidatePath('/app/staff')
  return { message: 'Password reset. New temporary password:', tempPassword: issued.tempPassword }
}

// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function setStaffActive(staffId: string, active: boolean, _prev: FormState, _form: FormData): Promise<FormState> {
  const manager = await requireStaff(['manager'])
  const id = parseId(staffId)
  if (!id || typeof active !== 'boolean') return { error: 'Staff member not found' }
  if (id === manager.staffId) return { error: "You can't deactivate your own account" }
  const supabase = await createClient()
  const { data: member, error: readError } = await supabase
    .from('staff')
    .select('id, name, is_owner')
    .eq('id', id)
    .eq('restaurant_id', manager.restaurantId)
    .maybeSingle()
  if (readError) return { error: fail('read staff', readError) }
  if (!member) return { error: 'Staff member not found' }
  // The owner can't be deactivated (also enforced by a DB trigger).
  if (member.is_owner) return { error: "The restaurant owner can't be deactivated" }
  const { error } = await supabase
    .from('staff')
    .update({ active })
    .eq('id', id)
    .eq('restaurant_id', manager.restaurantId)
  if (error) return { error: limitMessage(error) ?? fail('update staff', error) }
  invalidateTag(STAFF_TEAM_TAG)
  revalidatePath('/app/staff')
  return { message: active ? `${member.name} can log in again.` : `${member.name} can no longer log in.` }
}

// useActionState passes (prev, formData) after the bound arguments; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function toggleStaffShift(staffId: string, onShift: boolean, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['manager'])
  const id = parseId(staffId)
  if (!id || typeof onShift !== 'boolean') return { error: 'Staff member not found' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('set_staff_shift', {
    p_staff_id: id,
    p_on_shift: onShift,
  })
  if (error) return { error: fail('toggle staff shift', error) }
  invalidateTag(STAFF_TEAM_TAG)
  revalidatePath('/app', 'layout')
  revalidatePath('/app/staff')
  return { message: 'Shift status updated' }
}

export async function updateStaffShiftSchedule(staffId: string, _prev: FormState, form: FormData): Promise<FormState> {
  await requireStaff(['manager'])
  const id = parseId(staffId)
  if (!id) return { error: 'Staff member not found' }
  const clearing = form.get('clear') === '1'
  const parsed = clearing
    ? ({ ok: true, start: null, end: null } as const)
    : parseShiftTimePair(form.get('shiftStart'), form.get('shiftEnd'))
  if (!parsed.ok) return { error: parsed.error, values: formValues(form) }

  const supabase = await createClient()
  const { error } = await supabase.rpc('set_staff_shift', {
    p_staff_id: id,
    p_start: parsed.start as string,
    p_end: parsed.end as string,
    p_update_schedule: true,
  })
  if (error) return { error: fail('update staff shift schedule', error), values: formValues(form) }
  invalidateTag(STAFF_TEAM_TAG)
  revalidatePath('/app', 'layout')
  revalidatePath('/app/staff')
  return { message: parsed.start ? 'Shift schedule saved' : 'Shift schedule cleared' }
}
