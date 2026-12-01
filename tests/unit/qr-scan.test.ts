import { describe, it, expect } from 'vitest'
import { extractQrCodeFromScan } from '@/lib/qr/scan'

const CODE = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001'

describe('extractQrCodeFromScan', () => {
  it('extracts a table code from full URLs and /table subpaths', () => {
    expect(extractQrCodeFromScan(`https://servdeck.com/t/${CODE}`)).toBe(CODE)
    expect(extractQrCodeFromScan(`https://servdeck.com/t/${CODE}/table?lang=bn`)).toBe(CODE)
    expect(extractQrCodeFromScan(`  http://192.168.0.230:3000/t/${CODE}/  `)).toBe(CODE)
    expect(extractQrCodeFromScan(`/t/${CODE}`)).toBe(CODE)
  })

  it('accepts a raw 32-hex table code and lowercases it', () => {
    expect(extractQrCodeFromScan(CODE.toUpperCase())).toBe(CODE)
  })

  it.each([
    '',
    '   ',
    'https://servdeck.com/p/aaaaaaaaaaaaaaaaaaaaaaaaaaaa1001',
    'https://example.com/menu',
    'bkash://pay/123456',
    `https://servdeck.com/t/${'a'.repeat(65)}`,
  ])('rejects non-table QR string %j', (raw) => {
    expect(extractQrCodeFromScan(raw)).toBeNull()
  })
})
