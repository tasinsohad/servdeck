import { createBrowserClient } from '@supabase/ssr'
import { ADMIN_ACCESS_COOKIE_OPTIONS, isAdminAccessCookie } from './access-cookie'
import type { Database } from './database.types'

function build(opened: boolean) {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    // Not the library's singleton: it would keep the first sign-in when an admin opens or leaves a client's account.
    { isSingleton: false, ...(opened ? { cookieOptions: ADMIN_ACCESS_COOKIE_OPTIONS } : {}) },
  )
}

let current: { opened: boolean; client: ReturnType<typeof build> } | null = null

/**
 * The signed-in staff member's Supabase client in the browser, used only for Realtime subscriptions
 * (data is always re-read through the server). One instance per page, for the same sign-in the server uses.
 */
export function createBrowserSupabase() {
  const opened = document.cookie.split(';').some((part) => isAdminAccessCookie(part.trim().split('=')[0]))
  if (current?.opened !== opened) current = { opened, client: build(opened) }
  return current.client
}
