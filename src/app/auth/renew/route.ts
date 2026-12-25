import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { nextRenewal, renewalTimes } from '@/lib/supabase/session-expiry'

/**
 * Renews the sign-ins in this browser that are about to end and saves their new cookies. SessionKeeper calls it while
 * the app is open. A page opened with an ended sign-in still works: it renews in memory, and Supabase accepts the old
 * refresh token once more here, because it is the parent of the active one (docs: refresh token reuse detection).
 * This replaces a proxy in front of every page, which cost a second server and about 0.65 s on AWS Amplify.
 */
export async function POST(): Promise<Response> {
  const store = await cookies()
  const { own, opened } = renewalTimes(store.getAll())
  for (const [left, session] of [[own, 'own'], [opened, 'admin-access']] as const) {
    if (left !== 0) continue
    const supabase = await createClient(session)
    // A sign-in that was ended is cleared from the cookies here; after a network failure it stays, and the browser retries.
    const { error } = await supabase.auth.refreshSession()
    if (error) console.error('renewing a sign-in failed', error.code ?? error.name)
  }
  return Response.json({ renewIn: nextRenewal(store.getAll()) }, { headers: { 'cache-control': 'no-store' } })
}
