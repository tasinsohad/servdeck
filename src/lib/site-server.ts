import 'server-only'
import { headers } from 'next/headers'
import { baseUrlForRequest, siteUrl } from './site'

/** The base URL for QR codes on this request (see baseUrlForRequest). */
export async function requestSiteUrl(): Promise<string> {
  const h = await headers()
  return baseUrlForRequest(h.get('x-forwarded-host') ?? h.get('host'), h.get('x-forwarded-proto'), {
    isProduction: process.env.NODE_ENV === 'production',
    siteUrl: siteUrl(),
  })
}
