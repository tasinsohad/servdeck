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
