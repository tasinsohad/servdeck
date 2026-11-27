/** Supabase returns the enrolment QR code as SVG markup (some versions: already a data: URL). */
export function qrImageSrc(qrCode: string): string {
  return qrCode.startsWith('data:') ? qrCode : `data:image/svg+xml;utf8,${encodeURIComponent(qrCode)}`
}
