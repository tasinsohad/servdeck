import { isIP } from 'node:net'

type HeaderReader = { get(name: string): string | null }

/**
 * The client's address as the host reports it (Vercel: the first x-forwarded-for entry), or null.
 * Only for the audit log and the failed-login throttle — never for an access decision.
 */
export function clientIpFrom(headers: HeaderReader): string | null {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const candidate = forwarded || headers.get('x-real-ip')?.trim() || ''
  return isIP(candidate) ? candidate : null
}
