import 'server-only'
import { headers } from 'next/headers'
import QRCode from 'qrcode'
import { baseUrlForRequest, counterUrl, siteUrl, tableUrl } from './site'

/** The base URL for QR codes on this request (see baseUrlForRequest). */
export async function requestSiteUrl(): Promise<string> {
  const h = await headers()
  return baseUrlForRequest(h.get('x-forwarded-host') ?? h.get('host'), h.get('x-forwarded-proto'), {
    isProduction: process.env.NODE_ENV === 'production',
    siteUrl: siteUrl(),
  })
}

/** A table's customer URL and its QR code as an SVG string. */
export async function tableQr(qrCode: string, base: string): Promise<{ url: string; svg: string }> {
  const url = tableUrl(qrCode, base)
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
  return { url, svg }
}

/** The takeaway counter's guest URL and its QR code as an SVG string. */
export async function counterQr(code: string, base: string): Promise<{ url: string; svg: string }> {
  const url = counterUrl(code, base)
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
  return { url, svg }
}
