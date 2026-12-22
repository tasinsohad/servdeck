'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordActivity } from '@/lib/activity/log'
import { leaveAccount } from '@/lib/admin/access'
import { loginSchema } from '@/lib/validation'
import { loginEmailFor, normalizeBdMobile } from '@/lib/phone'
import { firstIssue, type FormState } from '@/lib/forms'

/** Resolves a mobile number to the staff account's actual Supabase auth email even if STAFF_LOGIN_EMAIL_DOMAIN changed. */
async function resolveStaffEmail(identifier: string): Promise<string | null> {
  const phone = normalizeBdMobile(identifier)
  const fallback = loginEmailFor(identifier)
  if (!phone || identifier.includes('@')) return fallback
  try {
    const admin = createAdminClient()
    const { data: staff } = await admin.from('staff').select('user_id').eq('phone', phone).maybeSingle()
    if (staff?.user_id) {
      const { data: authUser } = await admin.auth.admin.getUserById(staff.user_id)
      if (authUser.user?.email) return authUser.user.email
    }
  } catch {
    // Fall back to deterministic domain mapping if admin lookup fails.
  }
  return fallback
}

export async function logIn(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  const email = await resolveStaffEmail(parsed.data.identifier)
  if (!email) return { error: 'Enter your email or mobile number' }
  const supabase = await createClient('own')
  let { data, error } = await supabase.auth.signInWithPassword({ email, password: parsed.data.password })
  if (error) {
    const trimmed = parsed.data.password.trim()
    if (trimmed && trimmed !== parsed.data.password) {
      ;({ data, error } = await supabase.auth.signInWithPassword({ email, password: trimmed }))
    }
  }
  if (error) {
    console.error('login failed', error.code, error.message)
    return { error: 'Wrong email or password' }
  }

  // The staff app prefers an account opened from the admin panel, so a real login here must close it.
  await leaveAccount()

  if (data.user) {
    try {
      const { data: staff } = await createAdminClient()
        .from('staff')
        .select('id, name, role, restaurant_id')
        .eq('user_id', data.user.id)
        .maybeSingle()
      if (staff) {
        await recordActivity({
          restaurantId: staff.restaurant_id,
          actor: 'staff',
          staffId: staff.id,
          staffName: staff.name,
          staffRole: staff.role,
          action: 'auth.login',
          targetType: 'auth',
          targetId: staff.id,
          targetLabel: staff.name,
        })
      }
    } catch {
      // Never block sign-in if audit logging fails.
    }
  }
  redirect('/app')
}
