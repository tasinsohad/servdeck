import { revalidateTag } from 'next/cache'

export const PUBLIC_SETTINGS_TAG = 'public-settings'
export const CUSTOMER_MENU_TAG = 'customer-menu'
export const STAFF_MENU_TAG = 'staff-menu'
export const STAFF_TABLES_TAG = 'staff-tables'
export const STAFF_SETTINGS_TAG = 'staff-settings'
export const STAFF_TEAM_TAG = 'staff-team'
/** The platform AI import switch and provider setup (admin AI settings); anything caching "is AI import on?" uses it. */
export const AI_SETTINGS_TAG = 'ai-settings'

/** Expires one or more Next.js data-cache tags immediately (no stale grace window). */
export function invalidateTag(...tags: string[]) {
  for (const tag of tags) revalidateTag(tag, { expire: 0 })
}

/** Captures the server render timestamp outside JSX so client SWR knows if a cached route is stale. */
export function serverTimestamp(): number {
  return Date.now()
}
