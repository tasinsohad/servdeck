import 'server-only'
import type { createAdminClient } from '@/lib/supabase/admin'
import { MENU_IMAGES_BUCKET } from '@/lib/images'

type AdminClient = ReturnType<typeof createAdminClient>

/** The private bucket of AI menu-import photos (Plan 5), next to the public menu-images bucket. */
export const MENU_IMPORTS_BUCKET = 'menu-imports'

/**
 * Removes objects of menu-images (or the private menu-imports bucket) in batches of 100 through the Storage API
 * (hosted Supabase refuses direct deletes from storage.objects). Stops at the first failed batch.
 */
export async function removeStorageObjects(
  admin: AdminClient,
  paths: string[],
  bucket: typeof MENU_IMAGES_BUCKET | typeof MENU_IMPORTS_BUCKET = MENU_IMAGES_BUCKET,
): Promise<{ ok: boolean; removed: number }> {
  let removed = 0
  for (let i = 0; i < paths.length; i += 100) {
    const batch = paths.slice(i, i + 100)
    const { error } = await admin.storage.from(bucket).remove(batch)
    if (error) {
      console.error('storage remove failed', error.message)
      return { ok: false, removed }
    }
    removed += batch.length
  }
  return { ok: true, removed }
}
