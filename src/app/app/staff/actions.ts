'use server'

import { revalidatePath } from 'next/cache'
import { requireStaff } from '@/lib/auth/staff'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { newTempPassword } from '@/lib/codes'
import { staffLoginEmail } from '@/lib/phone'
import { staffAccountSchema } from '@/lib/validation'
import { firstIssue, type FormState } from '@/lib/forms'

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
  })
  if (authError) {
    const taken = authError.code === 'email_exists' || authError.code === 'user_already_exists'
    return { error: taken ? NUMBER_TAKEN : authError.message }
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
    await admin.auth.admin.deleteUser(created.user.id) // don't leave an orphan login behind
    return { error: staffError.code === '23505' ? NUMBER_TAKEN : staffError.message }
  }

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
  if (staffId === manager.staffId) return { error: 'You cannot reset your own password here' }

  // Read through the manager's own session: RLS proves this person is on their team.
  const supabase = await createClient()
  const { data: member, error } = await supabase
    .from('staff')
    .select('user_id, phone')
    .eq('id', staffId)
    .eq('restaurant_id', manager.restaurantId)
    .maybeSingle()
  if (error) return { error: error.message }
  if (!member) return { error: 'Staff member not found' }
  if (!member.phone) return { error: 'This account signs in with email and manages its own password' }

  const tempPassword = newTempPassword()
  const admin = createAdminClient()
  const { error: authError } = await admin.auth.admin.updateUserById(member.user_id, { password: tempPassword })
  if (authError) return { error: authError.message }
  const { error: flagError } = await admin.from('staff').update({ must_change_password: true }).eq('id', staffId)
  if (flagError) return { error: flagError.message }

  revalidatePath('/app/staff')
  return { message: 'Password reset. New temporary password:', tempPassword }
}

export async function setStaffActive(staffId: string, active: boolean): Promise<void> {
  const manager = await requireStaff(['manager'])
  if (staffId === manager.staffId) return // managers cannot lock themselves out
  const supabase = await createClient()
  const { error } = await supabase
    .from('staff')
    .update({ active })
    .eq('id', staffId)
    .eq('restaurant_id', manager.restaurantId)
  if (error) throw error
  revalidatePath('/app/staff')
}
