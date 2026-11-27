import 'server-only'
import type { createAdminClient } from '@/lib/supabase/admin'
import { fail } from '@/lib/actions'
import { newTempPassword } from '@/lib/codes'

type AdminClient = ReturnType<typeof createAdminClient>

/** Sets a new temporary password on a staff login (the manager's tool and the admin's use the same rule). */
export async function issueTempPassword(
  admin: AdminClient,
  userId: string,
): Promise<{ ok: true; tempPassword: string } | { ok: false; error: string }> {
  const tempPassword = newTempPassword()
  const { error } = await admin.auth.admin.updateUserById(userId, { password: tempPassword })
  if (error) return { ok: false, error: fail('updateUserById', error) }
  return { ok: true, tempPassword }
}
