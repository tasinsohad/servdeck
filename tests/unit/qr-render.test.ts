import { describe, it, expect, beforeAll } from 'vitest'
import { LOGO_MAX_SHARE, escapeXml, logoBox, qrLayers, renderQr, safeImageHref } from '@/lib/qr/render'
import { DEFAULT_QR_STYLE, DOT_STYLES, EYE_STYLES, type QrStyle } from '@/lib/qr/style'
import { decodeSvg, testLogo } from './helpers/qr-decode'

const URLS = [
  'https://servdeck.app/t/0123456789abcdef0123456789abcdef',
  'http://192.168.1.20:3000/t/0123456789abcdef0123456789abcdef',
  `https://servdeck.app/t/${'a'.repeat(64)}`, // the longest code the app accepts: a larger QR version
]
// [dots, eyes, background]: black on white, two brand palettes, and a pair just above the 4:1 limit.
const COLOURS: [string, string, string][] = [
  ['#000000', '#000000', '#ffffff'],
  ['#1e3a8a', '#b91c1c', '#fef3c7'],
  ['#14532d', '#14532d', '#ecfdf5'],
  ['#6b6b6b', '#6b6b6b', '#ffffff'],
]

let logo = ''
beforeAll(async () => {
  logo = await testLogo()
})

describe('renderQr decodes back to the URL', () => {
  const cases = URLS.flatMap((url) =>
    DOT_STYLES.flatMap((dots) =>
      EYE_STYLES.flatMap((eyes) =>
        [false, true].flatMap((codeLogo) => COLOURS.map((colours) => ({ url, dots, eyes, codeLogo, colours }))),
      ),
    ),
  )
  it('covers every combination', () => {
    expect(cases).toHaveLength(3 * 4 * 3 * 2 * 4)
  })
  it.each(cases.map((c) => [`${c.dots}/${c.eyes}/${c.codeLogo ? 'logo' : 'plain'}/${c.colours.join(',')}/${c.url.length}`, c]))(
    '%s',
    async (_name, { url, dots, eyes, codeLogo, colours: [dotColor, eyeColor, background] }) => {
      const style: QrStyle = { ...DEFAULT_QR_STYLE, dots, eyes, codeLogo, dotColor, eyeColor, background }
      expect(await decodeSvg(renderQr(url, style, codeLogo ? logo : null))).toBe(url)
    },
  )
})

describe('the logo', () => {
  it('raises error correction to H and covers at most 20 % of the code', () => {
    for (const url of URLS) {
      const plain = qrLayers(url, { ...DEFAULT_QR_STYLE, codeLogo: true }, null)
      expect(plain.level).toBe('M')
      expect(plain.logo).toBeNull()
      const withLogo = qrLayers(url, { ...DEFAULT_QR_STYLE, codeLogo: true }, logo)
      expect(withLogo.level).toBe('H')
      const box = withLogo.logo!
      expect((box.size * box.size) / (withLogo.modules * withLogo.modules)).toBeLessThanOrEqual(LOGO_MAX_SHARE)
      expect(withLogo.body).toContain('<image href="data:image/png;base64,')
    }
  })
  it('sits exactly in the middle', () => {
    for (const modules of [21, 25, 33, 37, 41, 57]) {
      const box = logoBox(modules)
      expect(box.start * 2 + box.size).toBe(modules)
      expect(Number.isInteger(box.start)).toBe(true)
    }
  })
  it('is left out when codeLogo is off, and an unsafe link is never drawn', () => {
    expect(qrLayers(URLS[0], DEFAULT_QR_STYLE, logo).body).not.toContain('<image')
    expect(qrLayers(URLS[0], { ...DEFAULT_QR_STYLE, codeLogo: true }, 'javascript:alert(1)').body).not.toContain('<image')
    expect(safeImageHref('https://x.supabase.co/storage/v1/object/public/menu-images/r/logo/a.webp')).not.toBeNull()
    expect(safeImageHref('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull()
  })
})

describe('escapeXml', () => {
  it('escapes markup and quotes', () => {
    expect(escapeXml(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
  })
})
