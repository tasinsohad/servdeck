import { cookies } from 'next/headers'
import { parseId } from '@/lib/actions'

export const GUEST_DEVICE_COOKIE = 'servdeck_guest_device'
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365

/**
 * Reads the anonymous browser UUID for a dine-in guest, if present.
 * Returns null if missing or when called outside a Next.js request scope (e.g. direct unit tests).
 */
export async function readGuestDeviceId(): Promise<string | null> {
  try {
    const store = await cookies()
    return parseId(store.get(GUEST_DEVICE_COOKIE)?.value)
  } catch {
    return null
  }
}

/**
 * Returns the guest browser UUID cookie, minting and storing one in HttpOnly cookies if missing.
 * Returns null only when called outside a Next.js request scope.
 */
export async function ensureGuestDeviceId(): Promise<string | null> {
  try {
    const store = await cookies()
    const existing = parseId(store.get(GUEST_DEVICE_COOKIE)?.value)
    if (existing) return existing
    const created = crypto.randomUUID()
    store.set(GUEST_DEVICE_COOKIE, created, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: COOKIE_MAX_AGE,
      secure: process.env.NODE_ENV === 'production',
    })
    return created
  } catch {
    return null
  }
}
