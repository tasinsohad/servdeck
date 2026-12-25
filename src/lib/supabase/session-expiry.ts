import { isAdminAccessCookie } from './access-cookie'

/** A sign-in is renewed this long before its access token ends (tokens last an hour). */
export const RENEW_BEFORE_SECONDS = 300

const OWN_COOKIE = /^sb-.*-auth-token(?:\.\d+)?$/

type Cookie = { name: string; value: string }

/** Seconds until this sign-in should be renewed: 0 = now (also when it cannot be read), null = no such sign-in. */
function secondsLeft(cookies: Cookie[], nowMs: number): number | null {
  if (cookies.length === 0) return null
  // @supabase/ssr stores a long session in numbered pieces: name.0, name.1, …
  const piece = (cookie: Cookie) => Number(/\.(\d+)$/.exec(cookie.name)?.[1] ?? -1)
  const raw = [...cookies].sort((a, b) => piece(a) - piece(b)).map((cookie) => cookie.value).join('')
  try {
    const text = raw.startsWith('base64-') ? Buffer.from(raw.slice(7), 'base64url').toString('utf8') : raw
    const { expires_at: end } = JSON.parse(text) as { expires_at?: unknown }
    return typeof end === 'number' ? Math.max(0, Math.floor(end - nowMs / 1000 - RENEW_BEFORE_SECONDS)) : 0
  } catch {
    return 0
  }
}

/** The browser's own sign-in and the client's account an admin opened live side by side; each is renewed alone. */
export function renewalTimes(cookies: Cookie[], nowMs: number = Date.now()) {
  return {
    own: secondsLeft(cookies.filter((cookie) => OWN_COOKIE.test(cookie.name)), nowMs),
    opened: secondsLeft(cookies.filter((cookie) => isAdminAccessCookie(cookie.name)), nowMs),
  }
}

/** When this browser should next ask for a renewal, in seconds; null when nobody is signed in. */
export function nextRenewal(cookies: Cookie[], nowMs?: number): number | null {
  const { own, opened } = renewalTimes(cookies, nowMs)
  if (own === null) return opened
  return opened === null ? own : Math.min(own, opened)
}
