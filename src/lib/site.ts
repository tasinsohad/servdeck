export function siteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'
}

export function tableUrl(qrCode: string, base: string = siteUrl()): string {
  return `${base.replace(/\/+$/, '')}/t/${qrCode}`
}

/** The takeaway counter's guest URL: each scan starts a new parcel. */
export function counterUrl(code: string, base: string = siteUrl()): string {
  return `${base.replace(/\/+$/, '')}/p/${code}`
}

// A host header value: a name or IPv4 address, or a bracketed IPv6 address, with an optional port.
const PLAIN_HOST = /^(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])(?::\d{1,5})?$/i

/**
 * The base URL printed into QR codes. Production always uses the configured site. In development it uses the
 * address the manager opened the app on, so codes printed from http://192.168.x.x:3000 (or an https tunnel)
 * open on a phone on the same network instead of pointing at the phone's own "localhost".
 */
export function baseUrlForRequest(
  host: string | null,
  proto: string | null,
  { isProduction, siteUrl }: { isProduction: boolean; siteUrl: string },
): string {
  if (isProduction || !host || !PLAIN_HOST.test(host)) return siteUrl
  return `${proto === 'https' ? 'https' : 'http'}://${host}`
}
