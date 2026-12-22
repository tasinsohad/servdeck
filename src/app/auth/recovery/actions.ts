'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { leaveAccount } from '@/lib/admin/access'
import { requestIp } from '@/lib/admin/auth'
import { isLoginBlocked, recordFailedLogin } from '@/lib/admin/audit'
import { LOCKED_OUT_MESSAGE } from '@/lib/admin/errors'
import { totpCodeSchema } from '@/lib/admin/forms'
import { safeNext } from '@/lib/auth/recovery'
import { fail } from '@/lib/actions'
import { firstIssue, type FormState } from '@/lib/forms'
import { changePasswordSchema } from '@/lib/validation'

export type RecoveryState = FormState & { needsCode?: boolean }

const EXPIRED = 'This link has expired or was already used. Ask for a new password-reset email.'

/** After a recovery link signed the browser in: set the new password (with the authenticator code if needed). */
export async function setNewPassword(next: string, prev: RecoveryState, form: FormData): Promise<RecoveryState> {
  const target = safeNext(next)
  const needsCode = prev.needsCode === true
  const parsed = changePasswordSchema.safeParse({ password: form.get('password') ?? '', confirm: form.get('confirm') ?? '' })
  if (!parsed.success) return { error: firstIssue(parsed.error), needsCode }

  const supabase = await createClient('own')
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: EXPIRED }

  const rawCode = form.get('code')
  if (typeof rawCode === 'string' && rawCode.trim() !== '') {
    const code = totpCodeSchema.safeParse(rawCode)
    if (!code.success) return { error: firstIssue(code.error), needsCode: true }
    const ip = await requestIp()
    const email = user.email ?? ''
    if (await isLoginBlocked(email, ip)) {
      await supabase.auth.signOut({ scope: 'local' })
      return { error: LOCKED_OUT_MESSAGE }
    }
    const { data: factors } = await supabase.auth.mfa.listFactors()
    const factor = factors?.totp[0]
    if (factor) {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.data })
      if (error) {
        await recordFailedLogin(email, 'totp', ip)
        return { error: "That code didn't work. Wait for the next code in your app and try again.", needsCode: true }
      }
    }
  }

  // Hosted Supabase: an account with a verified authenticator must be at aal2 to change its password.
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password })
  if (error?.code === 'insufficient_aal') {
    return { error: 'Enter the 6-digit code from your authenticator app to finish.', needsCode: true }
  }
  if (error?.code === 'same_password') return { error: 'Choose a password different from your old one', needsCode }
  if (error?.code === 'weak_password') return { error: 'Choose a longer, harder-to-guess password', needsCode }
  if (error) return { error: fail('updateUser', error), needsCode }
  await leaveAccount() // the staff app prefers an account opened from the admin panel
  redirect(target)
}
