import 'server-only'
import { z } from 'zod'
import { MENU_IMPORTS_BUCKET } from '@/lib/admin/storage'
import { detectImageType } from '@/lib/images'
import { countDishes, toReviewDraft, type ReviewDraft } from '@/lib/menu-import/draft'
import type { ImportErrorCode } from '@/lib/menu-import/status'
import { createAdminClient } from '@/lib/supabase/admin'
import { prepareMenuImage } from './image-prep'
import { removeImportPhotosAsServer } from './import-cleanup'
import { menuReader } from './reader'
import type { ExtractionResult, MenuImage, MenuReader } from './types'

// Reads one import's photos and stores the review draft, or why reading failed. Runs after the response
// (after() in startMenuImport) with the service role: only the server can claim an import and write its result and
// token usage, so a manager can fake neither. Never throws. Whatever happens after the claim, the import leaves
// `processing` (a crash or a failed save is stored as `failed`, best effort) and its photos are removed: they are
// only needed for reading (the review screen never shows them).

type Admin = ReturnType<typeof createAdminClient>
type Finish = { result: ReviewDraft; error: null } | { result: null; error: ImportErrorCode }
/** finish_menu_import's p_usage: who read the menu and, when the provider reports them, the tokens. */
type Usage = { provider: string; model: string | null } & Partial<Omit<NonNullable<ExtractionResult['usage']>, 'model'>>
type Outcome = { result: ExtractionResult; usage: Usage | null }

const claimedSchema = z.object({ restaurantId: z.string(), imagePaths: z.array(z.string()).min(1).max(5) })

/** `reader`: a stand-in for tests; by default the configured reader (null = not set up). */
export async function runMenuImport(importId: string, reader?: MenuReader | null): Promise<void> {
  let admin: Admin | null = null
  /** Set once the import is ours: from then on it must not stay `processing`. */
  let claimedPaths: string[] | null = null
  /** The reader's usage once it answered, so a failure after that still counts toward the monthly limit. */
  let usage: Usage | null = null
  let finished = false
  try {
    admin = createAdminClient()
    const { data, error } = await admin.rpc('claim_menu_import', { p_import_id: importId })
    if (error) {
      console.error('claim_menu_import failed', error.code, error.message)
      return
    }
    const job = claimedSchema.safeParse(data)
    if (!job.success) return // already claimed, or the restaurant is no longer active
    claimedPaths = job.data.imagePaths

    const outcome = await read(admin, job.data.imagePaths, reader === undefined ? await menuReader() : reader)
    usage = outcome.usage
    const finish = toFinish(outcome.result)
    const { error: finishError } = await admin.rpc('finish_menu_import', {
      p_import_id: importId,
      ...(finish.result ? { p_result: finish.result } : { p_error: finish.error }),
      ...(outcome.usage ? { p_usage: outcome.usage } : {}),
    })
    if (finishError) console.error('finish_menu_import failed', finishError.code, finishError.message)
    else finished = true
  } catch (error) {
    console.error('menu import run failed', error instanceof Error ? error.name : typeof error)
  }
  if (!admin || !claimedPaths) return
  // The draft could not be stored (or the run crashed): a plain failure instead of 10 minutes of "Reading".
  if (!finished) await failImport(admin, importId, usage)
  await removeImportPhotosAsServer(claimedPaths, admin)
}

/** Best effort: stores `failed` on an import still being read. Never throws. */
async function failImport(admin: Admin, importId: string, usage: Usage | null): Promise<void> {
  try {
    const { error } = await admin.rpc('finish_menu_import', {
      p_import_id: importId,
      p_error: 'failed',
      ...(usage ? { p_usage: usage } : {}),
    })
    if (error) console.error('finish_menu_import (failed) failed', error.code, error.message)
  } catch (error) {
    console.error('finish_menu_import (failed) crashed', error instanceof Error ? error.name : typeof error)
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
  if (!images.ok) return { result: { ok: false, error: images.error, usage: null }, usage: null }
  let result: ExtractionResult
  try {
    result = await reader.read(images.images)
  } catch (error) {
    console.error('menu reader crashed', error instanceof Error ? error.name : typeof error)
    result = { ok: false, error: 'failed', usage: null }
  }
  // The served model and tokens when the provider reported them, else the configured model.
  return { result, usage: { provider: reader.provider, ...(result.usage ?? { model: reader.model }) } }
}

type Downloaded = { ok: true; images: MenuImage[] } | { ok: false; error: ImportErrorCode }

/**
 * The photos in page order, shrunk and re-encoded for the provider (./image-prep.ts). photos_missing when one is
 * gone or is not really an image; failed (the message asks for a smaller photo) when one cannot be made small enough.
 */
async function download(admin: Admin, paths: string[]): Promise<Downloaded> {
  const files = await Promise.all(paths.map((path) => admin.storage.from(MENU_IMPORTS_BUCKET).download(path)))
  const images: MenuImage[] = []
  for (const file of files) {
    if (file.error || !file.data) return { ok: false, error: 'photos_missing' }
    const bytes = new Uint8Array(await file.data.arrayBuffer())
    const mediaType = detectImageType(bytes)
    if (!mediaType) return { ok: false, error: 'photos_missing' }
    const prepared = await prepareMenuImage(bytes, mediaType)
    if (!prepared.ok) return { ok: false, error: prepared.reason === 'too_large' ? 'failed' : 'photos_missing' }
    images.push(prepared.image)
  }
  return { ok: true, images }
}
