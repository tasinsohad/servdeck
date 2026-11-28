// What managers read when the database refuses something because of the restaurant's plan
// (see 20261130000130_plan_limits.sql, 20261130000160_storage_hygiene.sql and 20261201000200_menu_imports.sql).

/** A refusal as Supabase reports it (PostgrestError): the trigger's message, and the limit as its detail. */
type DbError = { code?: string; message: string; details?: string | null }

const LIMITS = {
  limit_tables: { one: 'active table', many: 'active tables', fix: 'Turn off a table you no longer use' },
  limit_staff: { one: 'active staff account', many: 'active staff accounts', fix: 'Deactivate someone who has left' },
  limit_dishes: { one: 'dish', many: 'dishes', fix: 'Delete dishes you no longer serve' },
} as const

export const ORDERING_LOCKED_MESSAGE =
  'Servdeck support has paused ordering for this restaurant. Contact support to resume it.'

/**
 * create_menu_import refuses with ai_import_disabled when either switch is off: Servdeck's platform-wide AI switch
 * or this restaurant's own. One sentence covers both, so it never names a provider or blames the restaurant.
 */
export const AI_IMPORT_DISABLED_MESSAGE =
  'AI menu import is turned off for now. Add dishes by hand, or contact Servdeck support to turn it on.'

/** This month's AI menu imports are used up (`limit` from the plan; 0 = the plan has none). */
export function aiImportLimitMessage(limit: number): string {
  if (limit === 0) return "Your plan doesn't include AI menu imports. Contact Servdeck support to add them."
  if (Number.isInteger(limit) && limit > 0) {
    return `Your plan allows ${limit} AI menu ${limit === 1 ? 'import' : 'imports'} a month, and this month's are used up. Add dishes by hand, or contact Servdeck support for more.`
  }
  return "This month's AI menu imports are used up. Add dishes by hand, or contact Servdeck support for more."
}

/** A plan limit or Servdeck's ordering lock → one sentence for the manager. Null for anything else (log it). */
export function limitMessage(error: DbError): string | null {
  if (error.message === 'ordering_locked') return ORDERING_LOCKED_MESSAGE
  if (error.message === 'ai_import_disabled') return AI_IMPORT_DISABLED_MESSAGE
  if (error.message === 'limit_ai_imports') {
    return aiImportLimitMessage(error.details ? Number(error.details) : Number.NaN)
  }
  if (!Object.hasOwn(LIMITS, error.message)) return null
  const { one, many, fix } = LIMITS[error.message as keyof typeof LIMITS]
  const limit = Number(error.details)
  const allowed = Number.isInteger(limit) && limit > 0 ? `${limit} ${limit === 1 ? one : many}` : `only so many ${many}`
  return `Your plan allows ${allowed}. ${fix}, or contact Servdeck support for more.`
}

export const UPLOAD_RATE_MESSAGE = 'Too many photo uploads in a short time. Wait a few minutes and try again.'

/** The manager-facing sentence for an upload the limits refused (full storage or too many uploads), else null. */
export function uploadRefusal(result: { quotaMb?: number; rateLimited?: boolean }): string | null {
  if (result.rateLimited) return UPLOAD_RATE_MESSAGE
  return result.quotaMb ? storageFullMessage(result.quotaMb) : null
}

export function storageFullMessage(quotaMb: number): string {
  return `Your plan's photo storage (${quotaMb} MB) is full. Remove photos you no longer use, or contact Servdeck support for more.`
}
