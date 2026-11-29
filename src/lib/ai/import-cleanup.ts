import 'server-only'
import { z } from 'zod'
import { MENU_IMPORTS_BUCKET } from '@/lib/admin/storage'
import { MAX_IMPORT_PHOTOS, isOwnImportPath } from '@/lib/menu-import/status'
import { createAdminClient } from '@/lib/supabase/admin'

// Removes menu-import photos nothing needs any more, with the service role through the Storage API (a delete on
// storage.objects would leave the files behind). Photos are only needed while an import is read; these are the ones
// left behind by a run that timed out or crashed, uploads abandoned before the import started, and old drafts.
// Best effort everywhere: a leftover photo is harmless (it no longer counts toward the upload cap after an hour), so
// failures are logged and never shown.

type Admin = ReturnType<typeof createAdminClient>

const staleSchema = z.array(z.string())

/** Removes up to MAX_IMPORT_PHOTOS photos of one import. Never throws. */
export async function removeImportPhotosAsServer(paths: string[], admin: Admin = createAdminClient()): Promise<void> {
  const capped = paths.slice(0, MAX_IMPORT_PHOTOS)
  if (capped.length === 0) return
  try {
    const { error } = await admin.storage.from(MENU_IMPORTS_BUCKET).remove(capped)
    if (error) console.error('remove import photos failed', capped.length, error.message)
  } catch (error) {
    console.error('remove import photos crashed', error instanceof Error ? error.name : typeof error)
  }
}

/**
 * This restaurant's import photos that no pending, processing or ready import uses and that are over an hour old
 * (menu_import_stale_objects, at most 100 a call), removed. Called after a manager uploads or starts an import.
 * Never throws.
 */
export async function removeStaleImportPhotos(restaurantId: string): Promise<void> {
  try {
    const admin = createAdminClient()
    const { data, error } = await admin.rpc('menu_import_stale_objects', { p_restaurant_id: restaurantId })
    if (error) {
      console.error('menu_import_stale_objects failed', error.code)
      return
    }
    const listed = staleSchema.safeParse(data)
    // Only ever this restaurant's imports/ folder, whatever the list says.
    const paths = listed.success ? listed.data.filter((path) => isOwnImportPath(restaurantId, path)) : []
    if (paths.length === 0) return
    const { error: removeError } = await admin.storage.from(MENU_IMPORTS_BUCKET).remove(paths)
    if (removeError) console.error('remove stale import photos failed', paths.length, removeError.message)
  } catch (error) {
    console.error('stale import photo cleanup crashed', error instanceof Error ? error.name : typeof error)
  }
}
