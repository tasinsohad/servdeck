'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { loginSchema } from '@/lib/validation'
import { loginEmailFor } from '@/lib/phone'
import { firstIssue, type FormState } from '@/lib/forms'

export async function logIn(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  const email = loginEmailFor(parsed.data.identifier)
  if (!email) return { error: 'Enter your email or a Bangladeshi mobile number' }
  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password: parsed.data.password })
  if (error) return { error: 'Wrong email or password' }
  redirect('/app')
}
