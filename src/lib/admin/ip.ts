import { isIP } from 'node:net'
import { onAmplify } from '@/lib/host'

type HeaderReader = { get(name: string): string | null }

/**
 * The client's address as the host reports it, or null.
 * Vercel writes x-forwarded-for itself, so its first entry is the client. AWS keeps what the visitor sent and adds
 * its own entries at the end, so there the first one can be forged: only CLIENT_IP_HOPS (the client's place counted
 * from the end, 1 = last) says which to believe. Until it is set the address is unknown (null) and the admin login
 * lock works per email only.
 * Only for the audit log and the failed-login throttle — never for an access decision.
 */
export function clientIpFrom(headers: HeaderReader): string | null {
  const forwarded = headers.get('x-forwarded-for')?.split(',').map((entry) => entry.trim()) ?? []
  if (onAmplify()) {
    const hops = Number(process.env.CLIENT_IP_HOPS)
    if (Number.isInteger(hops) && hops > 0) return valid(forwarded.at(-hops))
    // Compared with the access log's client_ip, this shows the number to set (docs/hosting-amplify.md).
    console.warn('CLIENT_IP_HOPS is not set; x-forwarded-for:', forwarded.join(', ').slice(0, 300))
    return null
  }
  return valid(forwarded[0] || headers.get('x-real-ip')?.trim())
}

function valid(candidate: string | undefined): string | null {
  return candidate && isIP(candidate) ? candidate : null
}
