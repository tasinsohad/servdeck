import type { createClient } from '@/lib/supabase/server'
import { MENU_IMAGES_BUCKET, imagePath, type ImageFile, type ImageKind } from '@/lib/images'

type Client = Awaited<ReturnType<typeof createClient>>

export type UploadResult = { ok: true; path: string } | { ok: false; message: string }

/** Uploads with the manager's own session, so the storage policies decide (never the service role). */
export async function uploadImage(
  supabase: Client,
  restaurantId: string,
  kind: ImageKind,
  image: ImageFile,
): Promise<UploadResult> {
  const path = imagePath(restaurantId, kind, image.ext)
  const { error } = await supabase.storage.from(MENU_IMAGES_BUCKET).upload(path, image.bytes, {
    contentType: image.contentType,
    cacheControl: '31536000', // paths are never reused, so the object can be cached for a year
    upsert: false,
  })
  return error ? { ok: false, message: error.message } : { ok: true, path }
}

/** Best effort: a leftover object is harmless, so failures are logged, not shown. */
export async function removeImage(supabase: Client, path: string): Promise<void> {
  const { error } = await supabase.storage.from(MENU_IMAGES_BUCKET).remove([path])
  if (error) console.error('remove image failed', path, error.message)
}
