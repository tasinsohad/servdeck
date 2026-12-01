import { parseQrCode } from '@/lib/actions'

const BARE_TABLE_CODE = /^[0-9a-f]{32}$/i
const TABLE_PATH = /^\/t\/([^/?#]+)(?:\/table)?\/?$/

/**
 * Extracts a table QR code from the text decoded by the in-page QR scanner.
 * Accepts full Servdeck table URLs (`https://…/t/<code>` or `/t/<code>/table`) or a raw 32-hex table code.
 */
export function extractQrCodeFromScan(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (BARE_TABLE_CODE.test(trimmed)) return trimmed.toLowerCase()

  try {
    const url = trimmed.startsWith('/') ? new URL(trimmed, 'https://servdeck.local') : new URL(trimmed)
    const match = TABLE_PATH.exec(url.pathname)
    if (!match) return null
    return parseQrCode(decodeURIComponent(match[1]))
  } catch {
    return null
  }
}
