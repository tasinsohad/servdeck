import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { ADMIN_ACCESS_COOKIE_OPTIONS, isAdminAccessCookie } from './access-cookie'
import type { Database } from './database.types'

/**
 * Which sign-in to use: 'current' (the staff app: the client account an admin opened, else the browser's own),
 * 'own' (the admin panel and login pages: never an opened account) or 'admin-access' (only an opened account).
 */
export type SessionChoice = 'current' | 'own' | 'admin-access'

export async function createClient(session: SessionChoice = 'current') {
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
            // Called from a Server Component: cookies are read-only there; proxy.ts refreshes them.
          }
        },
      },
    },
  )
}
