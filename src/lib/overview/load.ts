import type { createClient } from '@/lib/supabase/server'
import { parseOverview, type Overview } from './schemas'

type Client = Awaited<ReturnType<typeof createClient>>

/** Today's numbers for a restaurant, read with the manager's own session (RLS decides). */
export async function loadTodayOverview(supabase: Client, restaurantId: string): Promise<Overview> {
  const { data, error } = await supabase.rpc('get_today_overview', { p_restaurant_id: restaurantId })
  if (error) throw error
  return parseOverview(data)
}
