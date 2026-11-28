import 'server-only'
import { z } from 'zod'
import { MENU_IMPORTS_BUCKET } from '@/lib/admin/storage'
import { detectImageType } from '@/lib/images'
import { countDishes, toReviewDraft, type ReviewDraft } from '@/lib/menu-import/draft'
import type { ImportErrorCode } from '@/lib/menu-import/status'
import { createAdminClient } from '@/lib/supabase/admin'
import { menuReader } from './reader'
import type { ExtractionResult, MenuImage, MenuReader } from './types'

// Reads one import's photos and stores the review draft, or why reading failed. Runs after the response
// (after() in startMenuImport) with the service role: only the server can claim an import and write its result and
// token usage, so a manager can fake neither. Never throws; an import left half-done times out after 10 minutes.

type Admin = ReturnType<typeof createAdminClient>
type Finish = { result: ReviewDraft; error: null } | { result: null; error: ImportErrorCode }
/** finish_menu_import's p_usage: who read the menu and, when the provider reports them, the tokens. */
type Usage = { provider: string; model: string | null } & Partial<Omit<NonNullable<ExtractionResult['usage']>, 'model'>>
type Outcome = { result: ExtractionResult; usage: Usage | null }

const claimedSchema = z.object({ restaurantId: z.string(), imagePaths: z.array(z.string()).min(1).max(5) })

/** `reader`: a stand-in for tests; by default the configured reader (null = not set up). */
export async function runMenuImport(importId: string, reader?: MenuReader | null): Promise<void> {
  try {
    const admin = createAdminClient()
    const { data, error } = await admin.rpc('claim_menu_import', { p_import_id: importId })
    if (error) {
      console.error('claim_menu_import failed', error.code, error.message)
      return
    }
    const job = claimedSchema.safeParse(data)
    if (!job.success) return // already claimed, or the restaurant is no longer active

    const outcome = await read(admin, job.data.imagePaths, reader === undefined ? await menuReader() : reader)
    const finish = toFinish(outcome.result)
    const { error: finishError } = await admin.rpc('finish_menu_import', {
      p_import_id: importId,
      ...(finish.result ? { p_result: finish.result } : { p_error: finish.error }),
      ...(outcome.usage ? { p_usage: outcome.usage } : {}),
    })
    if (finishError) {
      console.error('finish_menu_import failed', finishError.code, finishError.message)
      return
    }
    // A failed import's photos are of no further use; a ready one keeps them until it is added or discarded.
    if (!finish.result) {
      const { error: removeError } = await admin.storage.from(MENU_IMPORTS_BUCKET).remove(job.data.imagePaths)
      if (removeError) console.error('remove import photos failed', removeError.message)
    }
  } catch (error) {
    console.error('menu import run failed', error instanceof Error ? error.name : typeof error)
  }
}

function toFinish(outcome: ExtractionResult): Finish {
  if (!outcome.ok) return { result: null, error: outcome.error }
  const draft = toReviewDraft(outcome.menu)
  return countDishes(draft) > 0 ? { result: draft, error: null } : { result: null, error: 'no_dishes' }
}

async function read(admin: Admin, paths: string[], reader: MenuReader | null): Promise<Outcome> {
  if (!reader) return { result: { ok: false, error: 'not_set_up', usage: null }, usage: null }
  const images = await download(admin, paths)
  if (!images) return { result: { ok: false, error: 'photos_missing', usage: null }, usage: null }
  let result: ExtractionResult
  try {
    result = await reader.read(images)
  } catch (error) {
    console.error('menu reader crashed', error instanceof Error ? error.name : typeof error)
    result = { ok: false, error: 'failed', usage: null }
  }
  // The served model and tokens when the provider reported them, else the configured model.
  return { result, usage: { provider: reader.provider, ...(result.usage ?? { model: reader.model }) } }
}

/** The photos as base64 with their real type (file signature), in page order; null if one is missing or not an image. */
async function download(admin: Admin, paths: string[]): Promise<MenuImage[] | null> {
  const files = await Promise.all(paths.map((path) => admin.storage.from(MENU_IMPORTS_BUCKET).download(path)))
  const images: MenuImage[] = []
  for (const file of files) {
    if (file.error || !file.data) return null
    const bytes = new Uint8Array(await file.data.arrayBuffer())
    const mediaType = detectImageType(bytes)
    if (!mediaType) return null
    images.push({ data: Buffer.from(bytes).toString('base64'), mediaType })
  }
  return images
}
