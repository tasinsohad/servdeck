import { z } from 'zod'

export const GENERIC_ERROR = 'Something went wrong. Please try again.'

/** Logs a failed database/storage/auth call server-side; returns a message that is safe to show. */
export function fail(context: string, error: { code?: string; message: string }): string {
  console.error(`${context} failed`, error.code, error.message)
  return GENERIC_ERROR
}

const uuid = z.uuid()

/** Ids reach actions as bound arguments or URL segments, so they are untrusted: lowercase UUID or null (Postgres compares uuids case-insensitively, so guards must too). */
export function parseId(value: unknown): string | null {
  const parsed = uuid.safeParse(value)
  return parsed.success ? parsed.data.toLowerCase() : null
}

/** Real codes are 32 hex characters; anon actions never look up anything longer than this. */
export const MAX_QR_CODE_LENGTH = 64

/** A QR code reaching an anon server action (untrusted): a string of 1–64 characters, or null. */
export function parseQrCode(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_QR_CODE_LENGTH ? value : null
}
