import { cache } from 'react'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { ADMIN_ACCESS_COOKIE_OPTIONS, isAdminAccessCookie } from './access-cookie'
import type { Database } from './database.types'

/**
 * Which sign-in to use: 'current' (the staff app: the client account an admin opened, else the browser's own),
 * 'own' (the admin panel and login pages: never an opened account) or 'admin-access' (only an opened account).
 */
export type SessionChoice = 'current' | 'own' | 'admin-access'

/** One client per page load, so a sign-in that ended while the browser was away is renewed once, not by every query. */
const clientFor = cache(async (session: SessionChoice) => {
  const cookieStore = await cookies()
  const opened =
    session === 'admin-access' ||
    (session === 'current' && cookieStore.getAll().some((cookie) => isAdminAccessCookie(cookie.name)))
  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      ...(opened ? { cookieOptions: ADMIN_ACCESS_COOKIE_OPTIONS } : {}),
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
          } catch {
            // Called from a Server Component: cookies are read-only there; /auth/renew saves the renewed sign-in.
          }
        },
      },
    },
  )
})

export async function createClient(session: SessionChoice = 'current') {
  return clientFor(session)
}
