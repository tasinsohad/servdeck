import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { checkAdmin } from '@/lib/admin/auth'

/**
 * checkAdmin() sends sessions older than 12 hours here: an admin is signed out (this device only; route handlers
 * can set cookies) and sees the login. Anyone else, such as a restaurant staff member following the URL, or an admin
 * whose session is still valid, is only redirected and stays signed in.
 */
export async function GET() {
  const gate = await checkAdmin()
  // Only a session that really expired is ended; anything else (a restaurant staff member, a valid admin) just goes on.
  if (gate.ok || gate.redirectTo !== '/admin/session-expired') redirect('/admin/login')
  const supabase = await createClient('own')
  await supabase.auth.signOut({ scope: 'local' })
  redirect('/admin/login?error=expired')
}
