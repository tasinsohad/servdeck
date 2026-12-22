import 'server-only'
import { cache } from 'react'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { adminRequires2fa } from './config'
import { clientIpFrom } from './ip'
import { can, OWNER_ONLY_MESSAGE, type AdminAction, type AdminRole } from './permissions'
import { isSessionExpired, sessionStartedAt } from './session'

export type AdminSession = {
  userId: string
  email: string
  role: AdminRole
  /** 'aal1' after the password, 'aal2' after the authenticator code. */
  aal: string
  /** When the password sign-in happened (seconds), from the JWT's amr claim. */
  startedAt: number | null
}

/**
 * The signed-in user if they are a platform admin, at any assurance level (the login, verify and enrol pages
 * need the aal1 case). getClaims() verifies the JWT (locally with asymmetric signing keys, otherwise through
 * the Auth server). Cached for the request.
 */
export const getAdminSession = cache(async (): Promise<AdminSession | null> => {
  const supabase = await createClient('own')
  const { data } = await supabase.auth.getClaims()
  const claims = data?.claims
  if (!claims?.sub) return null
  // A stolen access token outlives "log out everywhere" until it expires, so confirm its session still exists.
  const sessionId = typeof claims.session_id === 'string' ? claims.session_id : null
  if (!sessionId) return null
  const admin = createAdminClient()
  const [{ data: row, error }, { data: alive, error: aliveError }] = await Promise.all([
    admin.from('platform_admins').select('role').eq('user_id', claims.sub).maybeSingle(),
    admin.rpc('admin_session_alive', { p_session_id: sessionId }),
  ])
  if (error) throw error
  if (!row) return null
  if (aliveError) throw aliveError
  if (alive !== true) return null
  return {
    userId: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : '',
    role: row.role,
    aal: typeof claims.aal === 'string' ? claims.aal : 'aal1',
    startedAt: sessionStartedAt(claims.amr),
  }
})

/** True when this session's user has a verified authenticator (so an aal2 step exists for them). */
async function hasVerifiedFactor(): Promise<boolean> {
  const supabase = await createClient('own')
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  return data?.nextLevel === 'aal2'
}

export type AdminGate =
  | { ok: true; admin: AdminSession }
  | { ok: false; redirectTo: '/admin/login' | '/admin/login/verify' | '/admin/session-expired' }

/**
 * The admin gate without redirecting (route handlers answer 404 instead). With ADMIN_REQUIRE_2FA off, aal1 is
 * enough unless the admin has a verified authenticator.
 */
export async function checkAdmin(nowMs: number = Date.now()): Promise<AdminGate> {
  const session = await getAdminSession()
  if (!session) return { ok: false, redirectTo: '/admin/login' }
  if (session.aal !== 'aal2' && (adminRequires2fa() || (await hasVerifiedFactor()))) {
    return { ok: false, redirectTo: '/admin/login/verify' }
  }
  if (isSessionExpired(session.startedAt, nowMs)) return { ok: false, redirectTo: '/admin/session-expired' }
  return { ok: true, admin: session }
}

/** Every admin page and action starts here. The admin's id is taken from the session only. With roles, other admins go back to the overview. */
export async function requireAdmin(roles?: AdminRole[]): Promise<AdminSession> {
  const gate = await checkAdmin()
  if (!gate.ok) redirect(gate.redirectTo)
  if (roles && !roles.includes(gate.admin.role)) redirect('/admin')
  return gate.admin
}

/**
 * For server actions: the acting admin comes ONLY from the session here, never from form data; pass
 * `admin.userId` on to the RPC wrappers and audit writers.
 * The admin, or the sentence to show when their role may not do this. */
export async function adminFor(
  action: AdminAction,
): Promise<{ ok: true; admin: AdminSession } | { ok: false; error: string }> {
  const admin = await requireAdmin()
  return can(admin.role, action) ? { ok: true, admin } : { ok: false, error: OWNER_ONLY_MESSAGE }
}

export async function requestIp(): Promise<string | null> {
  return clientIpFrom(await headers())
}
