export function siteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'
}

export function tableUrl(qrCode: string, base: string = siteUrl()): string {
  return `${base.replace(/\/+$/, '')}/t/${qrCode}`
}
