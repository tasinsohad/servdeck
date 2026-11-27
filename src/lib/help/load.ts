import type { createClient } from '@/lib/supabase/server'
import { parseStaffCalls, type StaffCall } from './schemas'

type Client = Awaited<ReturnType<typeof createClient>>

/** A restaurant's open and claimed help calls, read with the staff member's own session (RLS decides). */
export async function loadActiveCalls(supabase: Client, restaurantId: string): Promise<StaffCall[]> {
  const { data, error } = await supabase.rpc('get_active_help_calls', { p_restaurant_id: restaurantId })
  if (error) throw error
  return parseStaffCalls(data)
}
