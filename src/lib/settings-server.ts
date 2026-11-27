import { createClient } from '@/lib/supabase/server'
import { FALLBACK_SETTINGS, parsePublicSettings, type PublicSettings } from './settings'

/** One small RPC (anon or signed in). A failure never blocks the page. */
export async function loadPublicSettings(): Promise<PublicSettings> {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('get_public_settings')
  if (error) {
    console.error('get_public_settings failed', error.code, error.message)
    return FALLBACK_SETTINGS
  }
  return parsePublicSettings(data)
}
