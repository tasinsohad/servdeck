// Supabase recovery links (the reset email, and admin:add's generateLink) pass /auth/v1/verify and then open
// redirectTo with the session in the URL fragment: implicit flow, because no PKCE verifier exists for a link
// someone else asked for (hosted behaviour).

export type RecoveryTokens = { access_token: string; refresh_token: string }

/** The session in a recovery link's fragment (#access_token=…&refresh_token=…&type=recovery), or null. */
export function parseRecoveryHash(hash: string): RecoveryTokens | null {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash)
  const access = params.get('access_token')
  const refresh = params.get('refresh_token')
  if (!access || !refresh) return null
  const type = params.get('type')
  if (type !== null && type !== 'recovery' && type !== 'magiclink') return null
  return { access_token: access, refresh_token: refresh }
}

export const RECOVERY_TARGETS = ['/app', '/admin'] as const
export type RecoveryTarget = (typeof RECOVERY_TARGETS)[number]

/** Where to go after choosing a password: never anywhere but the staff app or the admin area. */
export function safeNext(next: unknown): RecoveryTarget {
  return RECOVERY_TARGETS.find((target) => target === next) ?? '/app'
}

/** The redirectTo for recovery links. Must be under the project's Site URL or in its Redirect URLs. */
export function recoveryUrl(site: string, next: RecoveryTarget): string {
  return `${site.replace(/\/+$/, '')}/auth/recovery?next=${next}`
}
