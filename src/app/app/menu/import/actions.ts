'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { fail, parseId } from '@/lib/actions'
import { MENU_IMPORTS_BUCKET } from '@/lib/admin/storage'
import { aiMode } from '@/lib/ai/config'
import { removeStaleImportPhotos } from '@/lib/ai/import-cleanup'
import { runMenuImport } from '@/lib/ai/run-import'
import { requireStaff } from '@/lib/auth/staff'
import { CUSTOMER_MENU_TAG, STAFF_MENU_TAG, invalidateTag } from '@/lib/cache'
import type { FormState } from '@/lib/forms'
import { readImage } from '@/lib/images'
import { AI_IMPORT_DISABLED_MESSAGE, uploadRefusal } from '@/lib/limits'
import { toApplyPayload } from '@/lib/menu-import/apply'
import { reviewDraftSchema, type ReviewDraft } from '@/lib/menu-import/draft'
import {
  AI_NOT_SET_UP,
  DRAFT_UNREADABLE,
  IMPORT_NOT_FOUND,
  MAX_IMPORT_PHOTOS,
  NO_PHOTOS,
  STALE_MS,
  TOO_MANY_PHOTOS,
  addedMessage,
  appliedSchema,
  fixLinesMessage,
  importQuotaSchema,
  importRpcError,
  isWorking,
  ownImportPaths,
  type ImportPoll,
  type PhotoUpload,
} from '@/lib/menu-import/status'
import { removeImages, uploadImportImage } from '@/lib/storage'
import { createClient } from '@/lib/supabase/server'

const MENU = '/app/menu'
const IMPORT = '/app/menu/import'
/**
 * The menu-imports upload policy refused with AI import on: 30 photos are waiting (in imports still being read or
 * checked, or uploaded in the last hour).
 */
const IMPORT_PHOTOS_FULL =
  'Too many menu photos are waiting. Add or discard the imports you started, or try again in an hour.'

/** One menu photo per call: Vercel caps a request at 4.5 MB, so the browser sends the photos one by one. */
export async function uploadImportPhoto(form: FormData): Promise<PhotoUpload> {
  const staff = await requireStaff(['manager'])
  if (!(await aiMode())) return { error: AI_NOT_SET_UP }
  const image = await readImage(form.get('photo'))
  if (!image.ok) return { error: image.error }
  // After the response: photos left behind by earlier imports go (they no longer count toward the cap anyway).
  after(() => removeStaleImportPhotos(staff.restaurantId))
  const supabase = await createClient()
  const uploaded = await uploadImportImage(supabase, MENU_IMPORTS_BUCKET, staff.restaurantId, image)
  if (uploaded.ok) return { path: uploaded.path }
  const limited = uploadRefusal(uploaded)
  if (limited) return { error: limited }
  if (uploaded.refused) {
    // Only on a refusal: ask which rule said no (a switch turned off, or too many photos held).
    const { data } = await supabase.rpc('get_menu_import_quota', { p_restaurant_id: staff.restaurantId })
    const quota = importQuotaSchema.safeParse(data)
    return { error: quota.success && !quota.data.enabled ? AI_IMPORT_DISABLED_MESSAGE : IMPORT_PHOTOS_FULL }
  }
  return { error: fail('upload menu photo', { message: uploaded.message }) }
}

/**
 * Removes photos of an import that never started (a later upload failed). Only this restaurant's imports/ folder, and
 * at most one import's worth of photos per call.
 */
export async function removeImportPhotos(paths: string[]): Promise<void> {
  const staff = await requireStaff(['manager'])
  const own = ownImportPaths(staff.restaurantId, paths)?.slice(0, MAX_IMPORT_PHOTOS)
  if (!own || own.length === 0) return
  await removeImages(await createClient(), MENU_IMPORTS_BUCKET, own)
}

/** Creates the import and returns at once: the photos are read after the response, then the page polls. */
export async function startMenuImport(paths: string[]): Promise<FormState> {
  const staff = await requireStaff(['manager'])
  if (!(await aiMode())) return { error: AI_NOT_SET_UP }
  const own = ownImportPaths(staff.restaurantId, paths)
  if (!own || own.length === 0) return { error: NO_PHOTOS }
  if (own.length > MAX_IMPORT_PHOTOS) return { error: TOO_MANY_PHOTOS }

  const supabase = await createClient()
  const { data: importId, error } = await supabase.rpc('create_menu_import', {
    p_restaurant_id: staff.restaurantId,
    p_image_paths: own,
  })
  if (error) {
    // Not on import_in_progress: a double submit's first request has just started an import with these photos.
    if (error.message !== 'import_in_progress') await removeImages(supabase, MENU_IMPORTS_BUCKET, own)
    return { error: importRpcError(error) ?? fail('create menu import', error) }
  }
  // Runs after the response, within this page's maxDuration (300 s, see ./page.tsx).
  after(() => runMenuImport(importId))
  after(() => removeStaleImportPhotos(staff.restaurantId))
  redirect(`${IMPORT}/${importId}`)
}

/** The progress page's 3-second check: one indexed read, no Realtime. */
export async function pollMenuImport(importId: string): Promise<ImportPoll | null> {
  const staff = await requireStaff(['manager'])
  const id = parseId(importId)
  if (!id) return null
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('menu_imports')
    .select('status, created_at, started_at')
    .eq('id', id)
    .eq('restaurant_id', staff.restaurantId)
    .maybeSingle()
  if (error) {
    fail('read menu import', error)
    return null
  }
  if (!data) return null
  const since = Date.parse(data.started_at ?? data.created_at)
  return { status: data.status, stale: isWorking(data.status) && Date.now() - since > STALE_MS }
}

function parseDraft(value: FormDataEntryValue | null): ReviewDraft | null {
  if (typeof value !== 'string') return null
  try {
    const parsed = reviewDraftSchema.safeParse(JSON.parse(value))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

// useActionState passes (prev, formData) after the bound id
/** With photos chosen on the review screen, the new dishes' ids by draft key, so the browser can upload them. */
export type ApplyState = FormState & { dishIds?: Record<string, string> }

export async function applyMenuImport(importId: string, _prev: ApplyState, form: FormData): Promise<ApplyState> {
  const staff = await requireStaff(['manager'])
  const id = parseId(importId)
  if (!id) return { error: IMPORT_NOT_FOUND }
  const draft = parseDraft(form.get('draft'))
  if (!draft) return { error: DRAFT_UNREADABLE }

  const supabase = await createClient()
  const { data: categories, error: readError } = await supabase
    .from('menu_categories')
    .select('id')
    .eq('restaurant_id', staff.restaurantId)
  if (readError) return { error: fail('read categories', readError) }
  const built = toApplyPayload(
    draft,
    categories.map((category) => category.id),
  )
  if (!built.ok) return { error: fixLinesMessage(built.issues.length) }

  const { data, error } = await supabase.rpc('apply_menu_import', { p_import_id: id, p_payload: built.payload })
  if (error) return { error: importRpcError(error) ?? fail('apply menu import', error) }
  const applied = appliedSchema.safeParse(data)
  if (applied.success) await removeImages(supabase, MENU_IMPORTS_BUCKET, applied.data.imagePaths)
  invalidateTag(CUSTOMER_MENU_TAG, STAFF_MENU_TAG)
  revalidatePath(MENU)
  // Photos are waiting in the browser: hand back each draft dish's new id instead of leaving the page.
  if (form.get('withPhotos') === '1' && applied.success && applied.data.dishIds.length === built.dishKeys.length) {
    const dishIds = Object.fromEntries(built.dishKeys.map((key, index) => [key, applied.data.dishIds[index]]))
    return { message: addedMessage(applied.data.dishes), dishIds }
  }
  redirect(`${IMPORT}/${id}`)
}

// useActionState passes (prev, formData) after the bound id; both are unused here
/* eslint-disable-next-line @typescript-eslint/no-unused-vars */
export async function discardMenuImport(importId: string, _prev: FormState, _form: FormData): Promise<FormState> {
  await requireStaff(['manager'])
  const id = parseId(importId)
  if (!id) return { error: IMPORT_NOT_FOUND }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('discard_menu_import', { p_import_id: id })
  if (error) return { error: importRpcError(error) ?? fail('discard menu import', error) }
  await removeImages(supabase, MENU_IMPORTS_BUCKET, data ?? [])
  redirect(IMPORT)
}
