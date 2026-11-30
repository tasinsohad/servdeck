'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordActivity } from '@/lib/activity/log'
import { loginSchema } from '@/lib/validation'
import { loginEmailFor } from '@/lib/phone'
import { firstIssue, type FormState } from '@/lib/forms'

export async function logIn(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  const email = loginEmailFor(parsed.data.identifier)
  if (!email) return { error: 'Enter your email or a Bangladeshi mobile number' }
  const supabase = await createClient()
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: parsed.data.password })
  if (error) return { error: 'Wrong email or password' }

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
