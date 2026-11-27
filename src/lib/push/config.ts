import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'

// The only module that reads the push secrets. NEXT_PUBLIC_VAPID_PUBLIC_KEY is public (the browser needs it).

export type PushConfig = { publicKey: string; privateKey: string; subject: string }

/** VAPID settings for sending Web Push, or null when push is not configured (then nothing is sent). */
export function pushConfig(): PushConfig | null {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  const subject = process.env.VAPID_SUBJECT
  if (!publicKey || !privateKey || !subject) return null
  return { publicKey, privateKey, subject }
}

export const MIN_CRON_SECRET_LENGTH = 32

/** The bearer secret pg_net sends to /api/push/escalations, or null when it is missing or too short. */
export function cronSecret(): string | null {
  const secret = process.env.CRON_SECRET
  return secret && secret.length >= MIN_CRON_SECRET_LENGTH ? secret : null
}

/** True when the Authorization header is exactly "Bearer <secret>", compared in constant time. */
export function bearerMatches(header: string | null, secret: string): boolean {
  const match = /^Bearer (.+)$/.exec(header ?? '')
  if (!match) return false
  // Hash both sides so the comparison takes the same time whatever was sent.
  const given = createHash('sha256').update(match[1]).digest()
  const expected = createHash('sha256').update(secret).digest()
  return timingSafeEqual(given, expected)
}
