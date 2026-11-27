// Admin sessions end 12 hours after the password sign-in, whatever the refresh token says (Supabase's own
// session time-box is a paid project setting). getClaims() carries `amr` with a timestamp per method.

export const ADMIN_SESSION_MAX_SECONDS = 12 * 60 * 60

/** When the user last proved their first factor (password, recovery link…), in seconds; MFA entries are ignored. */
export function sessionStartedAt(amr: unknown): number | null {
  if (!Array.isArray(amr)) return null
  let latest: number | null = null
  for (const entry of amr) {
    if (typeof entry !== 'object' || entry === null) continue
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown }
    if (typeof method !== 'string' || typeof timestamp !== 'number') continue
    if (method === 'totp' || method.startsWith('mfa/')) continue
    if (latest === null || timestamp > latest) latest = timestamp
  }
  return latest
}

/** True when the session began more than 12 hours ago, or when we cannot tell when it began. */
export function isSessionExpired(startedAt: number | null, nowMs: number): boolean {
  return startedAt === null || nowMs / 1000 - startedAt > ADMIN_SESSION_MAX_SECONDS
}
