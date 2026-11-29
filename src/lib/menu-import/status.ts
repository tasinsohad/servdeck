import { z } from 'zod'
import { limitMessage } from '@/lib/limits'
import { staffOrderError } from '@/lib/orders/errors'

// Menu import statuses and failure codes as public.menu_imports stores them
// (supabase/migrations/20261201000200_menu_imports.sql), and every sentence a manager reads about an import.

export const IMPORT_STATUSES = ['pending', 'processing', 'ready', 'failed', 'applied', 'discarded'] as const
export type ImportStatus = (typeof IMPORT_STATUSES)[number]

export const IMPORT_ERROR_CODES = [
  'not_set_up',
  'unavailable',
  'photos_missing',
  'not_a_menu',
  'no_dishes',
  'refused',
  'too_long',
  'busy',
  'failed',
  'timed_out',
] as const
export type ImportErrorCode = (typeof IMPORT_ERROR_CODES)[number]

export const MAX_IMPORT_PHOTOS = 5
/** The progress page checks the import this often (customer-style polling, no Realtime). */
export const POLL_MS = 3_000
/** Same 10 minutes as create_menu_import's "stuck" rule. */
export const STALE_MS = 10 * 60_000

export const AI_NOT_SET_UP = "AI import isn't set up yet. Add dishes by hand for now."
export const NO_PHOTOS = 'Choose 1 to 5 photos of your printed menu'
export const TOO_MANY_PHOTOS = 'Choose at most 5 photos'
export const IMPORT_NOT_FOUND = 'Import not found. It may have been discarded.'
export const DRAFT_UNREADABLE = 'The review could not be read. Reload the page and try again.'
/** The [id] page's card for a ready import whose stored draft does not open. */
export const DRAFT_UNREADABLE_CARD = "This import's dishes can't be opened. Discard it and import the menu again."

/** uploadImportPhoto's answer: where the photo went, or why it did not. */
export type PhotoUpload = { path: string } | { error: string }
/** pollMenuImport's answer; stale = still pending/processing after 10 minutes. */
export type ImportPoll = { status: ImportStatus; stale: boolean }

export function isWorking(status: ImportStatus): boolean {
  return status === 'pending' || status === 'processing'
}

const CHIPS: Record<ImportStatus, { label: string; tone: string }> = {
  pending: { label: 'Reading', tone: 'bg-blue-50 text-blue-700' },
  processing: { label: 'Reading', tone: 'bg-blue-50 text-blue-700' },
  ready: { label: 'Ready to check', tone: 'bg-amber-50 text-amber-800' },
  failed: { label: 'Failed', tone: 'bg-red-50 text-red-700' },
  applied: { label: 'Added to menu', tone: 'bg-brand-tint text-brand-strong' },
  discarded: { label: 'Discarded', tone: 'bg-mist text-neutral-600' },
}

/** A status as a chip: colour and a word, never colour alone. */
export function statusChip(status: ImportStatus): { label: string; tone: string } {
  return CHIPS[status]
}

const ERROR_MESSAGES: Record<ImportErrorCode, string> = {
  not_set_up: AI_NOT_SET_UP,
  unavailable: "AI import isn't available right now. Add dishes by hand, or contact Servdeck support.",
  photos_missing: "We couldn't open your photos. Upload them again.",
  not_a_menu: "These photos don't look like a menu. Try a clearer photo of the printed menu.",
  no_dishes: "We couldn't find any dishes in these photos. Try a clearer photo, taken straight on in good light.",
  refused: "We couldn't read this menu. Try a clearer photo of the printed menu, or add dishes by hand.",
  too_long: 'This menu is too long to read in one go. Import fewer photos at a time.',
  busy: 'The menu reader is busy right now. Try again in a few minutes. This try does not count toward your monthly imports.',
  failed: 'Something went wrong while reading your menu. Try again with a clearer photo, or a smaller one.',
  timed_out: 'Reading your menu took too long. Try again, perhaps with fewer photos.',
}

/** A failed import's stored code → what the manager reads (never the API's own text). */
export function importErrorMessage(code: string | null): string {
  return code !== null && Object.hasOwn(ERROR_MESSAGES, code)
    ? ERROR_MESSAGES[code as ImportErrorCode]
    : ERROR_MESSAGES.failed
}

const RPC_ERRORS: Record<string, string> = {
  import_in_progress: 'A menu import is already running. Wait for it to finish.',
  import_not_found: IMPORT_NOT_FOUND,
  import_already_applied: 'These dishes were already added to your menu.',
  import_wrong_status: 'This import can no longer be changed.',
  invalid_import: 'Some lines are not valid. Check them and try again.',
}

/** A menu-import RPC's refusal → one sentence (plan limits and role checks included). Null: log it with fail(). */
export function importRpcError(error: { code?: string; message: string; details?: string | null }): string | null {
  return (
    limitMessage(error) ??
    (Object.hasOwn(RPC_ERRORS, error.message) ? RPC_ERRORS[error.message] : null) ??
    staffOrderError(error)
  )
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function flagsMessage(count: number): string {
  return count === 1 ? '1 price needs checking' : `${count} prices need checking`
}

export function fixLinesMessage(count: number): string {
  return `Fix ${plural(count, 'line', 'lines')} before adding the dishes to your menu.`
}

export function dishCountText(dishes: number, categories: number): string {
  return `${plural(dishes, 'dish', 'dishes')} in ${plural(categories, 'category', 'categories')}`
}

export function readyMessage(dishes: number): string {
  return `${dishes === 1 ? '1 dish is' : `${dishes} dishes are`} ready to add. Imported dishes go on the menu as available. Add a photo to any dish above, or later from its Edit page.`
}

export function addedMessage(dishes: number): string {
  return `Added ${plural(dishes, 'dish', 'dishes')} to your menu.`
}

/** After an import, some dish photos chosen on the review screen could not be saved. */
export function photosMissedMessage(missed: number): string {
  return `${plural(missed, 'dish photo', 'dish photos')} could not be saved. Add ${missed === 1 ? 'it' : 'them'} from the dish's Edit page.`
}

const count = z.number().int().min(0)

/** get_menu_import_quota() */
export const importQuotaSchema = z.object({
  enabled: z.boolean(),
  limit: count,
  used: count,
  activeId: z.string().nullable(),
})
export type ImportQuota = z.infer<typeof importQuotaSchema>

/** apply_menu_import() */
export const appliedSchema = z.object({
  categories: count,
  dishes: count,
  imagePaths: z.array(z.string()),
  /** The new dishes, in the payload's order (20261201000240_menu_import_dish_ids.sql). */
  dishIds: z.array(z.string()).default([]),
})

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

const RESTAURANT_ID = new RegExp(`^${UUID}$`)

/**
 * Where an import photo lives inside the private `menu-imports` bucket, after the `<restaurant_id>/` folder:
 * `imports/<uuid>.<jpg|png|webp>` (lowercase, as imagePath() writes it). The one place this layout is spelled out
 * in TypeScript; the bucket's storage policy checks the same shape.
 */
export const IMPORT_PHOTO_NAME = new RegExp(`^imports/${UUID}\\.(jpg|png|webp)$`)

/** True when `path` is an import photo in this restaurant's folder. */
export function isOwnImportPath(restaurantId: string, path: unknown): path is string {
  if (typeof path !== 'string' || !RESTAURANT_ID.test(restaurantId)) return false
  const folder = `${restaurantId}/`
  return path.startsWith(folder) && IMPORT_PHOTO_NAME.test(path.slice(folder.length))
}

/**
 * Photo paths sent by the browser (untrusted) → the same list if every one is an import photo in this restaurant's
 * folder, else null.
 */
export function ownImportPaths(restaurantId: string, paths: unknown): string[] | null {
  if (!Array.isArray(paths)) return null
  return paths.every((path) => isOwnImportPath(restaurantId, path)) ? (paths as string[]) : null
}
