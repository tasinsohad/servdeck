'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getAdminSession, requestIp } from '@/lib/admin/auth'
import { isLoginBlocked, recordFailedLogin, recordLogin } from '@/lib/admin/audit'
import { totpCodeSchema } from '@/lib/admin/forms'
import { LOCKED_OUT_MESSAGE } from '@/lib/admin/errors'
import { fail, parseId } from '@/lib/actions'
import { firstIssue, type FormState } from '@/lib/forms'

export type FinishState = FormState & { restart?: boolean; factorId?: string }
export type EnrolState = FormState & { factorId?: string; qrCode?: string; secret?: string }

const TOTP_OFF =
  'Authenticator apps are turned off for this Supabase project. Turn on TOTP in the dashboard (Authentication → Multi-Factor) and try again.'

/** Creates an (unverified) TOTP factor and returns its QR code and setup key for this admin only. */
// useActionState passes (prev, formData); both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function startEnrolment(_prev: EnrolState, _form: FormData): Promise<EnrolState> {
  const session = await getAdminSession()
  if (!session) redirect('/admin/login')
  const supabase = await createClient('own')
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors()
  if (listError) return { error: fail('mfa.listFactors', listError) }
  if (factors.totp.length > 0) redirect('/admin/login/verify')
  // A setup that was started but never confirmed would clash with a new one of the same name: remove it first.
  for (const factor of factors.all) {
    if (factor.factor_type === 'totp' && factor.status === 'unverified') {
      await supabase.auth.mfa.unenroll({ factorId: factor.id })
    }
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: 'Servdeck admin',
    issuer: 'Servdeck',
  })
  if (error) return { error: error.code === 'mfa_totp_enroll_not_enabled' ? TOTP_OFF : fail('mfa.enroll', error) }
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret }
}

/** Confirms the factor with its first code: two-step login is on and this session is aal2. */
export async function finishEnrolment(_prev: FinishState, form: FormData): Promise<FinishState> {
  const session = await getAdminSession()
  if (!session) redirect('/admin/login')
  const factorId = parseId(form.get('factorId'))
  if (!factorId) return { error: 'Start the setup again.' }
  const code = totpCodeSchema.safeParse(form.get('code') ?? '')
  if (!code.success) return { error: firstIssue(code.error) }
  const supabase = await createClient('own')
  const ip = await requestIp()
  if (await isLoginBlocked(session.email, ip)) {
    await supabase.auth.signOut({ scope: 'local' })
    return { error: LOCKED_OUT_MESSAGE }
  }
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.data })
  if (error) {
    // The setup is gone (expired or removed): the form starts over instead of asking for another code.
    // That is not a guess at a code, so it is not counted as a failed login.
    if (error.code === 'mfa_factor_not_found' || error.code === 'mfa_challenge_expired') {
      return { error: 'Start the setup again.', restart: true, factorId }
    }
    await recordFailedLogin(session.email, 'totp', ip)
    return { error: "That code didn't work. Wait for the next code in your app and try again." }
  }
  await recordLogin(session.userId, ip)
  redirect('/admin')
}
