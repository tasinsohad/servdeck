import type { createClient } from '@/lib/supabase/server'
import { parseOpenTabs, type OpenTab } from './schemas'

type Client = Awaited<ReturnType<typeof createClient>>

/** A restaurant's open tabs with their orders, read with the staff member's own session (RLS decides). */
export async function loadOpenTabs(supabase: Client, restaurantId: string): Promise<OpenTab[]> {
  const { data, error } = await supabase.rpc('get_open_tabs', { p_restaurant_id: restaurantId })
  if (error) throw error
  return parseOpenTabs(data)
}
