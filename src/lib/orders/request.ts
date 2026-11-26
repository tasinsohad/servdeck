import { z } from 'zod'

/** The request id used to submit one exact cart. Stored next to the cart until the order goes through. */
export type PendingRequest = { cart: string; requestId: string }

const storedRequest = z.object({ cart: z.string(), requestId: z.uuid() })

export function pendingRequestKey(qrCode: string): string {
  return `servdeck:order-request:${qrCode}`
}

/**
 * Reuses the stored request id while the cart is unchanged, so retrying after a lost response
 * returns the same order instead of placing a second one; a changed cart is a new request.
 */
export function requestIdFor(stored: string | null, cart: string, newId: () => string): PendingRequest {
  let json: unknown = null
  try {
    json = stored ? JSON.parse(stored) : null
  } catch {
    json = null
  }
  const parsed = storedRequest.safeParse(json)
  if (parsed.success && parsed.data.cart === cart) return parsed.data
  return { cart, requestId: newId() }
}

/** A random UUID v4. crypto.randomUUID() exists only on https/localhost; getRandomValues works on plain http too (phones on the LAN). */
export function newRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
