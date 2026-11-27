import 'server-only'
import { cache } from 'react'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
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
  const supabase = await createClient()
  const { data } = await supabase.auth.getClaims()
  const claims = data?.claims
  if (!claims?.sub) return null
  const { data: row, error } = await createAdminClient()
    .from('platform_admins')
    .select('role')
    .eq('user_id', claims.sub)
    .maybeSingle()
  if (error) throw error
  if (!row) return null
  return {
    userId: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : '',
    role: row.role,
    aal: typeof claims.aal === 'string' ? claims.aal : 'aal1',
    startedAt: sessionStartedAt(claims.amr),
  }
})

export type AdminGate =
  | { ok: true; admin: AdminSession }
  | { ok: false; redirectTo: '/admin/login' | '/admin/login/verify' | '/admin/session-expired' }

/** The admin gate without redirecting (route handlers answer 404 instead). */
export async function checkAdmin(nowMs: number = Date.now()): Promise<AdminGate> {
  const session = await getAdminSession()
  if (!session) return { ok: false, redirectTo: '/admin/login' }
  if (session.aal !== 'aal2') return { ok: false, redirectTo: '/admin/login/verify' }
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
