import 'server-only'
import { createHmac } from 'node:crypto'

/** Proves that this site itself asked for one import to be read: only the server knows the key. Null without one. */
export function importReadToken(importId: string): string | null {
  const key = process.env.SUPABASE_SECRET_KEY
  return key ? createHmac('sha256', key).update(`menu-import-read:${importId}`).digest('hex') : null
}
