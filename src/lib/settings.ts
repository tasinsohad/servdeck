import { z } from 'zod'

// Platform switches anyone may read (get_public_settings()): whether sign-ups are open and the staff banner.

export const publicSettingsSchema = z.object({ signupsOpen: z.boolean(), banner: z.string().nullable() })
export type PublicSettings = z.infer<typeof publicSettingsSchema>

/** If the read fails: sign-ups stay open (create_restaurant_with_manager checks again in the database), no banner. */
export const FALLBACK_SETTINGS: PublicSettings = { signupsOpen: true, banner: null }

export function parsePublicSettings(data: unknown): PublicSettings {
  const parsed = publicSettingsSchema.safeParse(data)
  return parsed.success ? parsed.data : FALLBACK_SETTINGS
}
