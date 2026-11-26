import type { ZodError } from 'zod'

export type FormState = { error?: string; message?: string }

export function firstIssue(error: ZodError): string {
  return error.issues[0]?.message ?? 'Invalid input'
}
