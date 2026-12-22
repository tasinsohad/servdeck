'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { leaveAccount } from '@/lib/admin/access'
import { signUpSchema } from '@/lib/validation'
import { firstIssue, type FormState } from '@/lib/forms'
import { makeRestaurantSlug } from '@/lib/slug'
import { loadPublicSettings } from '@/lib/settings-server'

const SIGNUPS_PAUSED = 'New restaurant sign-ups are paused right now. Please try again later.'

export async function signUp(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = signUpSchema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  // Closed by a Servdeck admin: refuse before creating a login (the database refuses the restaurant too).
  if (!(await loadPublicSettings()).signupsOpen) return { error: SIGNUPS_PAUSED }
  const { restaurantName, managerName, email, password } = parsed.data

  const supabase = await createClient('own')
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: managerName, restaurant_name: restaurantName } },
  })
  if (error) {
    console.error('signUp failed', error.code, error.message)
    if (error.code === 'user_already_exists' || error.code === 'email_exists') {
      return { error: 'That email is already registered. Log in instead.' }
    }
    return { error: 'Could not create your account. Please try again.' }
  }
  if (!data.session) {
    return { message: 'Check your email to confirm your account, then log in.' }
  }

  const { error: rpcError } = await supabase.rpc('create_restaurant_with_manager', {
    p_restaurant_name: restaurantName,
    p_slug: makeRestaurantSlug(restaurantName),
    p_manager_name: managerName,
  })
  if (rpcError) {
    console.error('create_restaurant_with_manager failed', rpcError.code, rpcError.message)
    if (rpcError.message === 'signups_closed') return { error: SIGNUPS_PAUSED }
    return { error: 'Could not create your restaurant. Please try again.' }
  }
  await leaveAccount() // the staff app prefers an account opened from the admin panel
  redirect('/app')
}
