import { unstable_cache } from 'next/cache'
import { PUBLIC_SETTINGS_TAG } from './cache'
import { createPublicClient } from '@/lib/supabase/public'
import { FALLBACK_SETTINGS, parsePublicSettings, type PublicSettings } from './settings'

const readCachedSettings = unstable_cache(
  async (): Promise<PublicSettings> => {
    const supabase = createPublicClient()
    const { data, error } = await supabase.rpc('get_public_settings')
    if (error) throw error
    return parsePublicSettings(data)
  },
  ['public-settings'],
  { tags: [PUBLIC_SETTINGS_TAG], revalidate: 60 },
)

/** Cached platform settings (invalidated when an admin updates settings). A failure never blocks the page. */
export async function loadPublicSettings(): Promise<PublicSettings> {
  try {
    return await readCachedSettings()
  } catch (error) {
    const err = error as { code?: string; message?: string }
    console.error('get_public_settings failed', err.code, err.message)
    return FALLBACK_SETTINGS
  }
}
