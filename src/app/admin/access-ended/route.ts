import { redirect } from 'next/navigation'
import { leaveAccount } from '@/lib/admin/access'

/**
 * requireStaff() sends a browser here when the client's account an admin had open is no longer valid (ended, expired
 * after 4 hours, or opened somewhere else). Route handlers can clear its cookie; the admin's own sign-in is kept.
 */
export async function GET() {
  await leaveAccount()
  redirect('/admin/restaurants?access=ended')
}
