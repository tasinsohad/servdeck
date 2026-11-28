import { z } from 'zod'
import type { createClient } from '@/lib/supabase/server'
import { MENU_IMAGES_BUCKET, imagePath, type ImageFile, type ImageKind } from '@/lib/images'

type Client = Awaited<ReturnType<typeof createClient>>

/** quotaMb is set when the restaurant's photo storage is full (show storageFullMessage()). */
export type UploadResult = { ok: true; path: string } | { ok: false; message: string; quotaMb?: number; rateLimited?: true }

const usageSchema = z.object({ usedBytes: z.number(), quotaMb: z.number().int().positive() })

/**
 * Uploads with the manager's own session, so the storage policies decide (never the service role). The policy
 * refuses a full folder; asking first turns that into a clear message. If the usage read fails, the upload is
 * still tried and the policy still decides.
 */
export async function uploadImage(
  supabase: Client,
  restaurantId: string,
  kind: ImageKind,
  image: ImageFile,
): Promise<UploadResult> {
  // At most 30 uploads per restaurant in 10 minutes. Only an explicit "no" stops the upload: if the check itself
  // fails, the storage policy and quota still apply.
  const { data: slot } = await supabase.rpc('take_upload_slot', { p_restaurant_id: restaurantId })
  if (slot === false) return { ok: false, message: 'upload rate limit', rateLimited: true }
  const { data: usage, error: usageError } = await supabase.rpc('get_storage_usage', { p_restaurant_id: restaurantId })
  if (!usageError) {
    const parsed = usageSchema.safeParse(usage)
    if (parsed.success && parsed.data.usedBytes >= parsed.data.quotaMb * 1048576) {
      return { ok: false, message: 'storage quota reached', quotaMb: parsed.data.quotaMb }
    }
  }
  const path = imagePath(restaurantId, kind, image.ext)
  const { error } = await supabase.storage.from(MENU_IMAGES_BUCKET).upload(path, image.bytes, {
    contentType: image.contentType,
    cacheControl: '31536000', // paths are never reused, so the object can be cached for a year
    upsert: false,
  })
  return error ? { ok: false, message: error.message } : { ok: true, path }
}

/** Best effort: a leftover object is harmless (the admin sweep removes it later), so failures are logged, not shown. */
export async function removeImage(supabase: Client, path: string): Promise<void> {
  const { error } = await supabase.storage.from(MENU_IMAGES_BUCKET).remove([path])
  if (error) console.error('remove image failed', path, error.message)
}

/**
 * An AI menu-import photo, into the private bucket the caller names (menu-imports, see src/lib/admin/storage.ts) at
 * `<restaurant_id>/imports/<uuid>.<ext>`. Same rate limit as menu photos, but no menu-photo quota: import photos sit
 * in their own bucket, whose upload policy allows both AI switches and at most 30 photos held per restaurant.
 * `refused` is set when that policy said no (show a short sentence, not the storage error).
 */
export async function uploadImportImage(
  supabase: Client,
  bucket: string,
  restaurantId: string,
  image: ImageFile,
): Promise<UploadResult & { refused?: true }> {
  const { data: slot } = await supabase.rpc('take_upload_slot', { p_restaurant_id: restaurantId })
  if (slot === false) return { ok: false, message: 'upload rate limit', rateLimited: true }
  const path = imagePath(restaurantId, 'imports', image.ext)
  const { error } = await supabase.storage.from(bucket).upload(path, image.bytes, {
    contentType: image.contentType,
    upsert: false,
  })
  if (!error) return { ok: true, path }
  const status = 'status' in error ? Number(error.status) : Number.NaN
  const refused = status === 403 || /row-level security/i.test(error.message)
  return refused ? { ok: false, message: error.message, refused: true } : { ok: false, message: error.message }
}

/** Best effort, like removeImage: several objects of one bucket in one call (nothing to do for an empty list). */
export async function removeImages(supabase: Client, bucket: string, paths: string[]): Promise<void> {
  if (paths.length === 0) return
  const { error } = await supabase.storage.from(bucket).remove(paths)
  if (error) console.error('remove images failed', paths.length, error.message)
}
