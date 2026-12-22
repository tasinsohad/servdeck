'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { endAccessOf } from '@/lib/admin/access'
import { getAdminSession, requestIp } from '@/lib/admin/auth'
import { afterPasswordPath } from '@/lib/admin/config'
import { isLoginBlocked, recordFailedLogin, recordLogin } from '@/lib/admin/audit'
import { adminLoginSchema, totpCodeSchema } from '@/lib/admin/forms'
import { LOCKED_OUT_MESSAGE } from '@/lib/admin/errors'
import { fail } from '@/lib/actions'
import { firstIssue, type FormState } from '@/lib/forms'

const WRONG_LOGIN = 'Wrong email or password'
const WRONG_CODE = "That code didn't work. Wait for the next code in your app and try again."

/** Step 1: email + password. Only platform admins continue; everyone else gets the same answer as a wrong password. */
export async function adminLogIn(_prev: FormState, form: FormData): Promise<FormState> {
  const parsed = adminLoginSchema.safeParse({ email: form.get('email') ?? '', password: form.get('password') ?? '' })
  if (!parsed.success) return { error: firstIssue(parsed.error) }
  const { email, password } = parsed.data
  const ip = await requestIp()
  const supabase = await createClient('own')
  if (await isLoginBlocked(email, ip)) {
    await supabase.auth.signOut({ scope: 'local' })
    return { error: LOCKED_OUT_MESSAGE }
  }
  const { data, error } = await supabase.auth.signInWithPassword({ email, password })
  if (error || !data.user) {
    await recordFailedLogin(email, 'password', ip)
    return { error: WRONG_LOGIN }
  }
  const { data: admin, error: adminError } = await createAdminClient()
    .from('platform_admins')
    .select('role')
    .eq('user_id', data.user.id)
    .maybeSingle()
  if (adminError) console.error('read platform_admins failed', adminError.code, adminError.message)
  if (adminError || !admin) {
    await supabase.auth.signOut({ scope: 'local' })
    await recordFailedLogin(email, 'not_admin', ip)
    return { error: WRONG_LOGIN }
  }
  const { data: factors } = await supabase.auth.mfa.listFactors()
  const next = afterPasswordPath(factors !== null && factors.totp.length > 0)
  // Without the authenticator step this is the end of the login, so record it here (with the step, verifyAdminCode does).
  if (next === '/admin') await recordLogin(data.user.id, ip)
  redirect(next)
}

/** Step 2: the 6-digit code. Success upgrades the cookie session to aal2. */
export async function verifyAdminCode(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await getAdminSession()
  if (!session) redirect('/admin/login')
  const code = totpCodeSchema.safeParse(form.get('code') ?? '')
  if (!code.success) return { error: firstIssue(code.error) }
  const supabase = await createClient('own')
  const ip = await requestIp()
  if (await isLoginBlocked(session.email, ip)) {
    await supabase.auth.signOut({ scope: 'local' })
    return { error: LOCKED_OUT_MESSAGE }
  }
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors()
  if (listError) return { error: fail('mfa.listFactors', listError) }
  const factor = factors.totp[0]
  if (!factor) redirect('/admin/enroll')
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.data })
  if (error) {
    await recordFailedLogin(session.email, 'totp', ip)
    return { error: WRONG_CODE }
  }
  await recordLogin(session.userId, ip)
  redirect('/admin')
}

export async function adminLogOut(): Promise<void> {
  const session = await getAdminSession()
  if (session) await endAccessOf(session.userId)
  const supabase = await createClient('own')
  // Global on purpose: "Use a different account" and the sign-out button end this admin's sessions on every device.
  await supabase.auth.signOut()
  redirect('/admin/login')
}
