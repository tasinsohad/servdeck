'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { endAccessOf } from '@/lib/admin/access'
import { requestIp, requireAdmin } from '@/lib/admin/auth'
import { recordAdminAction } from '@/lib/admin/audit'

/** "Log out everywhere": ends every session of this admin account (a shared or lost laptop). */
export async function logOutEverywhere(): Promise<void> {
  const admin = await requireAdmin()
  const ip = await requestIp()
  const auditError = await recordAdminAction(admin.userId, 'logout_everywhere', {}, ip)
  if (auditError) console.error('logout_everywhere was not logged')
  await endAccessOf(admin.userId)
  const supabase = await createClient('own')
  const { error } = await supabase.auth.signOut({ scope: 'global' })
  if (error) console.error('global sign-out failed', error.code, error.message)
  redirect('/admin/login')
}
