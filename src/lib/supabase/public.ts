import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

/** Cookie-free anon client safe to call inside unstable_cache() for public RPCs. */
export function createPublicClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  )
}
