import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

/** checkAdmin() sends sessions older than 12 hours here: sign out (route handlers can set cookies) and log in again. */
export async function GET() {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/admin/login?error=expired')
}
