import { revalidateTag } from 'next/cache'

export const PUBLIC_SETTINGS_TAG = 'public-settings'
export const CUSTOMER_MENU_TAG = 'customer-menu'

/** Expires a Next.js data-cache tag immediately (no stale grace window). */
export function invalidateTag(tag: string) {
  revalidateTag(tag, { expire: 0 })
}
