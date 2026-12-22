import 'server-only'
import { cookies } from 'next/headers'
import { createClient as createPlainClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { fail } from '@/lib/actions'
import { isAdminAccessCookie } from '@/lib/supabase/access-cookie'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { requestIp } from './auth'
import { adminRpcFailure } from './errors'

// An owner admin inside a client's account: a session of the restaurant owner's login, in a cookie of its own and
// recorded in admin_access_sessions (which names the admin in the activity log and ends it after 4 hours).
// Call these from server actions and route handlers only: they change cookies.

const TRY_AGAIN = "The owner's account could not be opened. Please try again."

const targetSchema = z.object({ email: z.string().min(1), lastSignInAt: z.string().nullable() })
const tokenSchema = z.object({ session_id: z.uuid() })

async function hasAccessCookie(): Promise<boolean> {
  return (await cookies()).getAll().some((cookie) => isAdminAccessCookie(cookie.name))
}

async function clearAccessCookies(): Promise<void> {
  const store = await cookies()
  for (const { name } of store.getAll()) if (isAdminAccessCookie(name)) store.delete(name)
}

/** The session id inside an access token Supabase just issued to this server (so its signature needs no check). */
function sessionIdOf(accessToken: string): string | null {
  try {
    const claims = tokenSchema.safeParse(JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8')))
    return claims.success ? claims.data.session_id : null
  } catch {
    return null
  }
}

/** adminId must come from the session (adminFor), never from form data. Null when the account is open in this browser. */
export async function openAccount(adminId: string, restaurantId: string): Promise<string | null> {
  const db = createAdminClient()
  const { data, error } = await db.rpc('admin_access_target', { p_admin_id: adminId, p_restaurant_id: restaurantId })
  if (error) return adminRpcFailure('admin_access_target', error)
  const target = targetSchema.parse(data)
  const ip = await requestIp()

  // A one-time sign-in made and used right here: nothing is emailed and the owner's password is not touched.
  // (Supabase keeps one such token per login, so a password-reset email the owner has not used yet stops working.)
  const { data: link, error: linkError } = await db.auth.admin.generateLink({ type: 'magiclink', email: target.email })
  if (linkError) return fail('generateLink', linkError)
  const oneTime = createPlainClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: signedIn, error: signInError } = await oneTime.auth.verifyOtp({
    type: 'email',
    token_hash: link.properties.hashed_token,
  })
  if (signInError || !signedIn.session) {
    console.error('admin access sign-in failed', signInError?.code, signInError?.message)
    return TRY_AGAIN
  }
  const { access_token, refresh_token } = signedIn.session
  const sessionId = sessionIdOf(access_token)

  // Recorded before the browser gets it: a session the database does not know as an admin's never leaves the server.
  const { error: startError } = sessionId
    ? await db.rpc('admin_start_access', {
        p_admin_id: adminId,
        p_restaurant_id: restaurantId,
        p_session_id: sessionId,
        p_owner_last_sign_in_at: target.lastSignInAt ?? undefined,
        p_ip: ip,
      })
    : { error: { message: 'no session id in the access token' } }
  if (startError) {
    const { error: dropError } = await db.auth.admin.signOut(access_token, 'local')
    if (dropError) console.error('dropping an unrecorded access session failed', dropError.code)
    return adminRpcFailure('admin_start_access', startError)
  }

  await clearAccessCookies()
  const access = await createClient('admin-access')
  const { error: cookieError } = await access.auth.setSession({ access_token, refresh_token })
  if (cookieError) {
    await db.rpc('admin_end_access', { p_session_id: sessionId!, p_ip: ip })
    return fail('open account setSession', cookieError)
  }
  return null
}

/** Leaves the client's account open in this browser, if any. The browser's own sign-in stays. Never throws. */
export async function leaveAccount(): Promise<void> {
  try {
    if (!(await hasAccessCookie())) return
    const access = await createClient('admin-access')
    const { data } = await access.auth.getClaims()
    const sessionId = data?.claims.session_id
    if (typeof sessionId === 'string') {
      const { error } = await createAdminClient().rpc('admin_end_access', {
        p_session_id: sessionId,
        p_ip: await requestIp(),
      })
      if (error) console.error('admin_end_access failed', error.code, error.message)
    }
  } catch (error) {
    console.error('leaving an opened account failed', error instanceof Error ? error.message : error)
  }
  await clearAccessCookies()
}

/** When an admin logs out: ends every account they have open, on any device. */
export async function endAccessOf(adminId: string): Promise<void> {
  const { error } = await createAdminClient().rpc('admin_end_access', {
    p_admin_id: adminId,
    p_ip: await requestIp(),
  })
  if (error) console.error('admin_end_access failed', error.code, error.message)
  await clearAccessCookies()
}
