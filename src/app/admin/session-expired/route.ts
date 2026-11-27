import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getAdminSession } from '@/lib/admin/auth'

/**
 * checkAdmin() sends sessions older than 12 hours here: an admin is signed out (this device only; route handlers
 * can set cookies) and sees the login. Anyone else, such as a restaurant staff member following the URL, is only
 * redirected and stays signed in.
 */
export async function GET() {
  const admin = await getAdminSession()
  if (!admin) redirect('/admin/login')
  const supabase = await createClient()
  await supabase.auth.signOut({ scope: 'local' })
  redirect('/admin/login?error=expired')
}
